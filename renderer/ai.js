/* MacNotes AI panel (renderer) — Gemini features.
   Handwriting recognition, summary, Q&A chat and flashcards/quiz for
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
  var panelCtx = null; // open dialog: selectTab/resultOf/isConfigured
  var chatByNotebook = {}; // nbId -> [{role:'user'|'model', text}]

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

  /* No text yet: explain inside THIS tab (the tab stays selected —
     bouncing the owner back to a "recognize first" prompt in place of
     every other tool is what made the dialog feel stuck on
     Recognize). The button switches to the Recognize tab, runs it
     there, and offers a Continue back to the original tool. */
  function showNoText(result, actionBtns, retry, fromTab) {
    result.innerHTML = '';
    var box = el('div', 'ai-empty');
    box.appendChild(el('p', null,
      'There is no text to work with yet — this ' +
      (scope === 'page' ? 'page' : 'notebook') +
      ' is handwriting so far. Recognize the current page first, then I can use it.'));
    var btn = el('button', 'pill-btn solid', '✍️ Recognize this page first');
    btn.onclick = async function () {
      if (!panelCtx) return;
      panelCtx.selectTab('recognize');
      var text = await runRecognize(panelCtx.resultOf('recognize'), actionBtns);
      if (text && retry) {
        var cont = el('button', 'pill-btn solid', 'Continue →');
        cont.onclick = function () {
          if (fromTab) panelCtx.selectTab(fromTab);
          retry();
        };
        panelCtx.resultOf('recognize').appendChild(cont);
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
    if (!text) { showNoText(result, actionBtns, function () { runSummarize(result, actionBtns); }, 'summarize'); return; }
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
      showNoText(result, actionBtns, function () { runChat(result, actionBtns); }, 'ask');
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
    if (!text) { showNoText(result, actionBtns, function () { runFlashcards(result, actionBtns); }, 'flashcards'); return; }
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

  /* ---------------- AI panel ----------------
     Real tabs: one equal-width tab per tool, each with its own panel
     that keeps its result while you switch around. Tabs ALWAYS
     switch — even before AI is set up, and even when the notebook is
     handwriting-only (that state is explained inside the tab, it
     never bounces you back to Recognize). Only the action button
     inside a panel runs anything / can be disabled. */
  async function openPanel() {
    var nb = notebook();
    if (!nb) { deps.toast('Open a notebook first, then tap ✨ AI'); return; }
    var modal = deps.openModal('✨ AI tools',
      'Powered by Gemini. Your notes are sent to Google only when you press an AI button — nothing leaves this Mac in the background.', true);

    var banner = el('div', 'ai-banner muted small', 'Checking AI setup…');
    modal.body.appendChild(banner);

    var TABS = [
      { id: 'recognize', label: '✍️ Recognize handwriting',
        desc: 'Transcribe the handwriting on the current page into text you can copy or insert as a text box. The recognized text is saved with the page, so the other tools can use it.',
        action: '✍️ Recognize this page',
        run: function (result, btns) { runRecognize(result, btns); } },
      { id: 'summarize', label: '📝 Summarize', scope: true,
        desc: 'A short summary with the key points, from the text on this page or in the whole notebook (recognized handwriting counts).',
        action: '📝 Summarize',
        run: function (result, btns) { runSummarize(result, btns); } },
      { id: 'ask', label: '💬 Ask a question',
        desc: 'Chat about this notebook — definitions, explanations, or a quick recap before your exam. Answers use the text in the whole notebook.',
        action: null, run: null },
      { id: 'flashcards', label: '🃏 Flashcards & quiz', scope: true,
        desc: 'Flip-card flashcards and a multiple-choice quiz made from this page or the whole notebook.',
        action: '🃏 Make flashcards & quiz',
        run: function (result, btns) { runFlashcards(result, btns); } },
    ];

    var configured = null; // null = still checking
    var scopePainters = [];
    function makeScopeRow() {
      var row = el('div', 'row-gap ai-actions ai-scope');
      row.appendChild(el('b', 'ai-scope-label', 'Use:'));
      var pageChoice = el('button', 'choice', 'This page');
      var nbChoice = el('button', 'choice', 'Whole notebook');
      function paint() {
        pageChoice.classList.toggle('selected', scope === 'page');
        nbChoice.classList.toggle('selected', scope === 'notebook');
      }
      pageChoice.onclick = function () { scope = 'page'; scopePainters.forEach(function (p) { p(); }); };
      nbChoice.onclick = function () { scope = 'notebook'; scopePainters.forEach(function (p) { p(); }); };
      scopePainters.push(paint); paint();
      row.append(pageChoice, nbChoice);
      return row;
    }

    var tabBar = el('div', 'ai-tabs');
    tabBar.setAttribute('role', 'tablist');
    modal.body.appendChild(tabBar);

    var panels = {}; // id -> {tab, panel, result, actionBtn, askStarted}
    var actionBtns = [];
    TABS.forEach(function (def) {
      var tab = el('button', 'ai-tab', def.label);
      tab.setAttribute('role', 'tab');
      tab.dataset.aiTab = def.id;
      tabBar.appendChild(tab);

      var panel = el('section', 'ai-panel');
      panel.setAttribute('role', 'tabpanel');
      panel.dataset.aiPanel = def.id;
      panel.appendChild(el('p', 'ai-panel-desc', def.desc));
      if (def.scope) panel.appendChild(makeScopeRow());
      var entry = { tab: tab, panel: panel, result: null, actionBtn: null, askStarted: false };
      if (def.action) {
        var row = el('div', 'row-gap ai-actions');
        var btn = el('button', 'pill-btn solid', def.action);
        btn.onclick = function () { if (!busy) def.run(entry.result, actionBtns); };
        row.appendChild(btn);
        panel.appendChild(row);
        entry.actionBtn = btn;
        actionBtns.push(btn);
      }
      var result = el('div', 'ai-result');
      result.setAttribute('aria-live', 'polite');
      panel.appendChild(result);
      entry.result = result;
      panels[def.id] = entry;
      modal.body.appendChild(panel);
      tab.onclick = function () { selectTab(def.id); };
    });

    function renderAsk() {
      var entry = panels.ask;
      if (configured === false) {
        entry.result.innerHTML = '';
        entry.result.appendChild(el('p', 'muted',
          'Once Mie has set AI up on this Mac, you can ask questions here right away — you don’t need to enter anything yourself.'));
        entry.askStarted = false;
        return;
      }
      // (Re)render until the chat is actually up, so recognizing a
      // page in another tab unblocks Ask without reopening the dialog.
      if (!entry.askStarted) {
        deps.syncCurrentPage();
        entry.askStarted = !!collectNotebookText(notebook());
        runChat(entry.result, actionBtns);
      }
    }

    function selectTab(id) {
      TABS.forEach(function (def) {
        var entry = panels[def.id];
        var active = def.id === id;
        entry.tab.classList.toggle('selected', active);
        entry.tab.setAttribute('aria-selected', active ? 'true' : 'false');
        entry.panel.classList.toggle('hidden', !active);
      });
      if (id === 'ask') renderAsk();
    }
    tabBar.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      var ids = TABS.map(function (d) { return d.id; });
      var cur = ids.indexOf(document.activeElement && document.activeElement.dataset.aiTab);
      if (cur < 0) return;
      var next = ids[(cur + (e.key === 'ArrowRight' ? 1 : ids.length - 1)) % ids.length];
      selectTab(next);
      panels[next].tab.focus();
    });

    panelCtx = {
      selectTab: selectTab,
      resultOf: function (id) { return panels[id].result; },
      isConfigured: function () { return configured; },
    };
    selectTab('recognize');

    var close = el('button', 'pill-btn', 'Close');
    close.onclick = deps.closeModal;
    modal.actions.appendChild(close);

    try {
      var status = await callAi('status');
      if (status && status.configured) {
        configured = true;
        banner.textContent = 'AI is ready ✓ (Gemini · ' + (status.model || 'flash') + ') — no setup needed.';
        banner.classList.add('ai-banner-ok');
      } else {
        configured = false;
        banner.textContent = 'AI isn’t set up yet — ask Mie to set it up for you 🌸';
        banner.classList.add('ai-banner-warn');
        // Disable only the actions, never the tabs: every tab still
        // opens and explains itself.
        actionBtns.forEach(function (b) { b.disabled = true; });
        if (!panels.ask.panel.classList.contains('hidden')) renderAsk();
      }
    } catch (err) {
      configured = false;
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
    },
  };
})();
