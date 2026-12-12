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
      flip.onclick = function () {
        flipped = !flipped;
        flip.classList.toggle('flipped', flipped);
        if (flipped && deps.onActivity) deps.onActivity('flashcard', 1);
      };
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

  /* ---------------- d. mind map ----------------
     AI returns a validated tree (main/ai.js parseMindMap); here it is
     laid out radially (default) or as a left-to-right tree, rendered
     as SVG with pan/zoom, click-to-collapse branches, PNG export and
     optional save into the notebook as a page image. */
  var BRANCH_COLORS = ['#C65D7B', '#7E6BB0', '#2F9E44', '#E08A2E',
    '#1971C2', '#D6455B', '#0E9594', '#9B5FA6'];

  function countLeaves(node, collapsed) {
    if (!node.children || !node.children.length || collapsed.has(node)) return 1;
    return node.children.reduce(function (sum, c) { return sum + countLeaves(c, collapsed); }, 0);
  }

  /* Pure layout (also used by the harness): returns positioned nodes
     [{node,label,detail,x,y,depth,branch,parent,hasChildren,collapsed}]
     plus edges [{from,to,branch}] referencing node indexes. */
  function layoutMindMap(map, mode, collapsed) {
    collapsed = collapsed || new Set();
    var nodes = [];
    var edges = [];
    var root = { label: map.title, children: map.children || [] };
    function add(node, x, y, depth, branch, parentIdx) {
      var idx = nodes.length;
      nodes.push({
        node: node, label: node.label, detail: node.detail || '',
        x: x, y: y, depth: depth, branch: branch, parent: parentIdx,
        hasChildren: !!(node.children && node.children.length),
        collapsed: collapsed.has(node),
      });
      if (parentIdx >= 0) edges.push({ from: parentIdx, to: idx, branch: branch });
      return idx;
    }
    var rootIdx = add(root, 0, 0, 0, -1, -1);
    var branches = root.children;
    if (!branches.length) return { nodes: nodes, edges: edges };

    if (mode === 'tree') {
      var rowH = 64, colW = 230;
      var totalLeaves = branches.reduce(function (sum, b) { return sum + countLeaves(b, collapsed); }, 0);
      var cursor = -(totalLeaves - 1) * rowH / 2;
      function placeTree(node, depth, branch, parentIdx) {
        var kids = (node.children && !collapsed.has(node)) ? node.children : [];
        var startCursor = cursor;
        var childIdxs = kids.map(function (kid) { return placeTree(kid, depth + 1, branch, -2); });
        var y;
        if (kids.length) {
          y = (nodes[childIdxs[0]].y + nodes[childIdxs[childIdxs.length - 1]].y) / 2;
        } else {
          y = cursor;
          cursor += rowH;
        }
        var idx = add(node, depth * colW, y, depth, branch, parentIdx);
        childIdxs.forEach(function (ci) {
          nodes[ci].parent = idx;
          edges.push({ from: idx, to: ci, branch: branch });
        });
        void startCursor;
        return idx;
      }
      branches.forEach(function (branchNode, i) { placeTree(branchNode, 1, i, rootIdx); });
      return { nodes: nodes, edges: edges };
    }

    /* radial: each branch owns an angular sector sized by leaf count */
    var total = branches.reduce(function (sum, b) { return sum + countLeaves(b, collapsed); }, 0);
    var radii = [0, 215, 400, 560, 700];
    function placeRadial(node, depth, branch, parentIdx, a0, a1) {
      var angle = (a0 + a1) / 2;
      var r = radii[Math.min(depth, radii.length - 1)];
      var idx = add(node, Math.cos(angle) * r, Math.sin(angle) * r * 0.82, depth, branch, parentIdx);
      var kids = (node.children && !collapsed.has(node)) ? node.children : [];
      if (!kids.length) return idx;
      var kidTotal = kids.reduce(function (sum, c) { return sum + countLeaves(c, collapsed); }, 0);
      var cursorA = a0;
      kids.forEach(function (kid) {
        var span = (a1 - a0) * countLeaves(kid, collapsed) / kidTotal;
        placeRadial(kid, depth + 1, branch, idx, cursorA, cursorA + span);
        cursorA += span;
      });
      return idx;
    }
    var start = -Math.PI / 2;
    branches.forEach(function (branchNode, i) {
      var span = Math.PI * 2 * countLeaves(branchNode, collapsed) / total;
      placeRadial(branchNode, 1, i, rootIdx, start, start + span);
      start += span;
    });
    return { nodes: nodes, edges: edges };
  }

  function wrapLabel(text, maxChars) {
    var words = String(text || '').split(/\s+/).filter(Boolean);
    var lines = [];
    var line = '';
    words.forEach(function (w) {
      if ((line + ' ' + w).trim().length > maxChars && line) { lines.push(line); line = w; }
      else line = (line + ' ' + w).trim();
    });
    if (line) lines.push(line);
    return lines.slice(0, 3);
  }

  async function runMindMap(result, actionBtns) {
    var nb = notebook(); if (!nb) return;
    deps.syncCurrentPage();
    var text = collectScopeText(nb, deps.getPageIndex());
    if (!text) { showNoText(result, actionBtns, function () { runMindMap(result, actionBtns); }); return; }
    setBusy(true, actionBtns);
    showLoading(result, 'Drawing a mind map of your ' + scope + '…');
    try {
      var out = await callAi('mindmap', { scope: scope, title: notebookTitle(nb), text: text });
      renderMindMap(result, out.map);
    } catch (err) {
      showError(result, err, function () { runMindMap(result, actionBtns); });
    } finally {
      setBusy(false, actionBtns);
    }
  }

  function renderMindMap(result, map) {
    var mode = 'radial';
    var collapsed = new Set();
    var view = { x: 0, y: 0, scale: 0.52 };
    var layout = null;

    result.innerHTML = '';
    result.appendChild(el('h4', 'ai-heading', '🗺️ Mind map — ' + map.title));
    result.appendChild(el('p', 'muted small',
      'Drag to pan, scroll to zoom, click a node with ＋/− to fold its branch.'));

    var toolbar = el('div', 'row-gap ai-actions');
    var radialBtn = el('button', 'choice selected', '◎ Radial');
    var treeBtn = el('button', 'choice', '🌳 Tree');
    var zoomOut = el('button', 'pill-btn', '−');
    var zoomIn = el('button', 'pill-btn', '＋');
    var reset = el('button', 'pill-btn', 'Reset view');
    var exportBtn = el('button', 'pill-btn', '📷 Export PNG');
    var saveBtn = el('button', 'pill-btn solid', 'Save into notebook');
    toolbar.append(radialBtn, treeBtn, zoomOut, zoomIn, reset, exportBtn, saveBtn);
    result.appendChild(toolbar);

    var viewport = el('div', 'mindmap-viewport');
    var svgNS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('class', 'mindmap-svg');
    var world = document.createElementNS(svgNS, 'g');
    svg.appendChild(world);
    viewport.appendChild(svg);
    result.appendChild(viewport);

    function nodeSize(n) {
      var lines = wrapLabel(n.label, n.depth === 0 ? 20 : 19);
      var w = Math.max(86, Math.min(196, 34 + Math.max.apply(null, lines.map(function (l) { return l.length; })) * 8.2));
      var h = 30 + lines.length * 17 + (n.detail ? 15 : 0);
      return { w: w, h: h, lines: lines };
    }

    function draw() {
      layout = layoutMindMap(map, mode, collapsed);
      world.innerHTML = '';
      world.setAttribute('transform',
        'translate(' + view.x + ' ' + view.y + ') scale(' + view.scale + ')');
      layout.edges.forEach(function (e) {
        var a = layout.nodes[e.from], b = layout.nodes[e.to];
        var path = document.createElementNS(svgNS, 'path');
        var mx = (a.x + b.x) / 2;
        path.setAttribute('d', 'M ' + a.x + ' ' + a.y +
          ' C ' + mx + ' ' + a.y + ', ' + mx + ' ' + b.y + ', ' + b.x + ' ' + b.y);
        path.setAttribute('class', 'mindmap-edge');
        path.setAttribute('stroke', BRANCH_COLORS[e.branch % BRANCH_COLORS.length]);
        world.appendChild(path);
      });
      layout.nodes.forEach(function (n) {
        var size = nodeSize(n);
        var g = document.createElementNS(svgNS, 'g');
        g.setAttribute('class', 'mindmap-node depth-' + n.depth);
        g.setAttribute('transform', 'translate(' + (n.x - size.w / 2) + ' ' + (n.y - size.h / 2) + ')');
        var rect = document.createElementNS(svgNS, 'rect');
        rect.setAttribute('width', size.w);
        rect.setAttribute('height', size.h);
        rect.setAttribute('rx', n.depth === 0 ? 24 : 16);
        var color = n.depth === 0 ? '#C65D7B' : BRANCH_COLORS[n.branch % BRANCH_COLORS.length];
        rect.setAttribute('fill', n.depth <= 1 ? color : '#FFF9FB');
        rect.setAttribute('stroke', color);
        g.appendChild(rect);
        size.lines.forEach(function (line, i) {
          var t = document.createElementNS(svgNS, 'text');
          t.setAttribute('x', size.w / 2);
          t.setAttribute('y', 24 + i * 17);
          t.setAttribute('text-anchor', 'middle');
          t.setAttribute('class', 'mindmap-label' + (n.depth <= 1 ? ' on-color' : ''));
          t.textContent = line;
          g.appendChild(t);
        });
        if (n.detail) {
          var d = document.createElementNS(svgNS, 'text');
          d.setAttribute('x', size.w / 2);
          d.setAttribute('y', 24 + size.lines.length * 17);
          d.setAttribute('text-anchor', 'middle');
          d.setAttribute('class', 'mindmap-detail' + (n.depth <= 1 ? ' on-color' : ''));
          d.textContent = n.detail.length > 30 ? n.detail.slice(0, 29) + '…' : n.detail;
          g.appendChild(d);
        }
        if (n.hasChildren && n.depth > 0) {
          var badge = document.createElementNS(svgNS, 'g');
          badge.setAttribute('class', 'mindmap-fold');
          var circle = document.createElementNS(svgNS, 'circle');
          circle.setAttribute('cx', size.w - 2);
          circle.setAttribute('cy', 2);
          circle.setAttribute('r', 10);
          circle.setAttribute('fill', '#FFF9FB');
          circle.setAttribute('stroke', color);
          badge.appendChild(circle);
          var sign = document.createElementNS(svgNS, 'text');
          sign.setAttribute('x', size.w - 2);
          sign.setAttribute('y', 7);
          sign.setAttribute('text-anchor', 'middle');
          sign.setAttribute('class', 'mindmap-fold-sign');
          sign.textContent = n.collapsed ? '+' : '−';
          badge.appendChild(sign);
          g.appendChild(badge);
          g.style.cursor = 'pointer';
          g.addEventListener('click', function () {
            if (collapsed.has(n.node)) collapsed.delete(n.node);
            else collapsed.add(n.node);
            draw();
          });
        }
        world.appendChild(g);
      });
    }

    function centerView() {
      var rect = viewport.getBoundingClientRect();
      view.x = rect.width / 2 - (mode === 'tree' ? 240 * view.scale : 0);
      view.y = rect.height / 2;
    }
    radialBtn.onclick = function () {
      mode = 'radial';
      radialBtn.classList.add('selected'); treeBtn.classList.remove('selected');
      view.scale = 0.52; centerView(); draw();
    };
    treeBtn.onclick = function () {
      mode = 'tree';
      treeBtn.classList.add('selected'); radialBtn.classList.remove('selected');
      view.scale = 0.52; centerView(); draw();
    };
    zoomIn.onclick = function () { view.scale = Math.min(2.2, view.scale * 1.2); draw(); };
    zoomOut.onclick = function () { view.scale = Math.max(0.18, view.scale / 1.2); draw(); };
    reset.onclick = function () { view.scale = 0.52; centerView(); draw(); };

    var drag = null;
    viewport.addEventListener('pointerdown', function (e) {
      drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y };
      viewport.setPointerCapture(e.pointerId);
    });
    viewport.addEventListener('pointermove', function (e) {
      if (!drag) return;
      view.x = drag.vx + (e.clientX - drag.x);
      view.y = drag.vy + (e.clientY - drag.y);
      draw();
    });
    viewport.addEventListener('pointerup', function () { drag = null; });
    viewport.addEventListener('wheel', function (e) {
      e.preventDefault();
      view.scale = Math.max(0.18, Math.min(2.2, view.scale * (e.deltaY < 0 ? 1.1 : 0.9)));
      draw();
    }, { passive: false });

    /* Render the current layout to an offscreen canvas for PNG export
       and save-into-notebook (same drawing, print-friendly scale). */
    function renderPngCanvas() {
      var current = layoutMindMap(map, mode, collapsed);
      var padPx = 70;
      var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      current.nodes.forEach(function (n) {
        var s = nodeSize(n);
        minX = Math.min(minX, n.x - s.w / 2); maxX = Math.max(maxX, n.x + s.w / 2);
        minY = Math.min(minY, n.y - s.h / 2); maxY = Math.max(maxY, n.y + s.h / 2);
      });
      var scale = 2;
      var canvas = document.createElement('canvas');
      canvas.width = Math.ceil((maxX - minX + padPx * 2) * scale);
      canvas.height = Math.ceil((maxY - minY + padPx * 2) * scale);
      var ctx = canvas.getContext('2d');
      ctx.scale(scale, scale);
      ctx.translate(padPx - minX, padPx - minY);
      ctx.fillStyle = '#FFF9FB';
      ctx.fillRect(minX - padPx, minY - padPx, canvas.width / scale, canvas.height / scale);
      current.edges.forEach(function (e) {
        var a = current.nodes[e.from], b = current.nodes[e.to];
        ctx.strokeStyle = BRANCH_COLORS[e.branch % BRANCH_COLORS.length];
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.bezierCurveTo((a.x + b.x) / 2, a.y, (a.x + b.x) / 2, b.y, b.x, b.y);
        ctx.stroke();
      });
      current.nodes.forEach(function (n) {
        var s = nodeSize(n);
        var color = n.depth === 0 ? '#C65D7B' : BRANCH_COLORS[n.branch % BRANCH_COLORS.length];
        ctx.fillStyle = n.depth <= 1 ? color : '#FFF9FB';
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(n.x - s.w / 2, n.y - s.h / 2, s.w, s.h, n.depth === 0 ? 24 : 16);
        else ctx.rect(n.x - s.w / 2, n.y - s.h / 2, s.w, s.h);
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = n.depth <= 1 ? '#FFFFFF' : '#4A2B3A';
        ctx.font = (n.depth === 0 ? '700 17px' : '600 14.5px') + ' -apple-system, sans-serif';
        ctx.textAlign = 'center';
        s.lines.forEach(function (line, i) {
          ctx.fillText(line, n.x, n.y - s.h / 2 + 24 + i * 17);
        });
        if (n.detail) {
          ctx.font = '11.5px -apple-system, sans-serif';
          ctx.globalAlpha = 0.85;
          ctx.fillText(n.detail.length > 30 ? n.detail.slice(0, 29) + '…' : n.detail,
            n.x, n.y - s.h / 2 + 24 + s.lines.length * 17);
          ctx.globalAlpha = 1;
        }
      });
      return canvas;
    }

    exportBtn.onclick = async function () {
      var dataUrl = renderPngCanvas().toDataURL('image/png');
      var name = 'mind-map-' + map.title.replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '-').toLowerCase() + '.png';
      if (deps.exportPng) {
        var saved = await deps.exportPng(dataUrl, name);
        if (saved) deps.toast('Mind map PNG exported 📷');
      } else {
        var a = document.createElement('a');
        a.href = dataUrl; a.download = name; a.click();
      }
    };
    saveBtn.onclick = async function () {
      if (!deps.insertImage) { deps.toast('Saving into the notebook needs a newer MacNotes'); return; }
      var dataUrl = renderPngCanvas().toDataURL('image/png');
      await deps.insertImage('mind-map.png', dataUrl);
      deps.toast('Mind map saved onto this page 🗺️');
      deps.closeModal();
    };

    requestAnimationFrame(function () { centerView(); draw(); });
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
    var mindBtn = el('button', 'pill-btn', '🗺️ Mind map');
    var actionBtns = [recognizeBtn, summarizeBtn, chatBtn, cardsBtn, mindBtn];
    recognizeBtn.title = 'Transcribe the handwriting on the current page';
    recognizeBtn.onclick = function () { if (!busy) runRecognize(result, actionBtns); };
    summarizeBtn.onclick = function () { if (!busy) runSummarize(result, actionBtns); };
    chatBtn.onclick = function () { if (!busy) runChat(result, actionBtns); };
    cardsBtn.onclick = function () { if (!busy) runFlashcards(result, actionBtns); };
    mindBtn.title = 'Turn these notes into a visual mind map';
    mindBtn.onclick = function () { if (!busy) runMindMap(result, actionBtns); };
    actionRow.append(recognizeBtn, summarizeBtn, chatBtn, cardsBtn, mindBtn);
    modal.body.appendChild(actionRow);
    result.appendChild(el('p', 'muted',
      'Pick a tool above. Recognize works on the current page; Summarize, Flashcards and Mind map use the scope you picked; Ask chats about the whole notebook.'));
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
      layoutMindMap: layoutMindMap,
      renderMindMap: renderMindMap,
    },
  };
})();
