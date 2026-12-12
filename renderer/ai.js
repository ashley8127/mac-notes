/* MacNotes AI panel (renderer) — Gemini / Claude / OpenAI-compatible.
   Handwriting recognition, summary, Q&A chat and flashcards/quiz for
   the open notebook. All network + key handling lives in the main
   process (main/ai.js); this file only renders UI and passes note
   text / a page image over IPC when the owner presses an AI button.
   Flashcard sets are saved to
   localStorage['macnotes-flashcard-sets'] so the desk stack in the
   room (Flashcard sets) can list and re-open them later. Sets live
   in folders (localStorage['macnotes-flashcard-folders'], ~10 sets
   per folder, like files in a folder); AI-generated sets and sets
   from deleted folders sit in "Loose sets". The owner can also add
   a set by hand with a 4-line-per-card template (word /
   pronunciation / meaning / example, cards split by a blank line)
   and pick the set's colour.
   Zero setup by default: Mie provisions ai-config.json on the Mac
   (Gemini + gemini-3.5-flash). Settings → AI additionally lets the
   owner switch provider, endpoint, model and key; the saved key
   itself is never sent back to this renderer. */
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

  /* ---------------- saved flashcard sets + folders ----------------
     Every set is persisted (newest first, capped) so it shows up in
     the Flashcard sets library on the desk. Storage is renderer
     localStorage, like the theme and pen settings.

     Folders are "books" on the desk: each holds up to
     FLASHCARD_FOLDER_SET_CAP sets, like files in a folder. A set
     points at its folder with folderId; sets without one (every
     AI-generated set, and sets whose folder was deleted) are shown
     under "Loose sets" so nothing ever disappears. Old stored sets
     (front/back cards only, no folderId/colour/source) normalize
     into that shape unchanged, and manual vocabulary cards keep a
     derived front/back so older builds still read them. */
  var FLASHCARD_STORAGE_KEY = 'macnotes-flashcard-sets';
  var FLASHCARD_FOLDER_STORAGE_KEY = 'macnotes-flashcard-folders';
  var FLASHCARD_SET_CAP = 200;
  var FLASHCARD_FOLDER_CAP = 50;
  var FLASHCARD_FOLDER_SET_CAP = 10; // ~10 sets per folder/book
  var FLASHCARD_CARD_CAP = 100;
  var FLASHCARD_COLORS = ['#E88CA0', '#F2B183', '#EFD08A', '#A8DFCF',
    '#8FB8DD', '#CEB5D4', '#F3C6D3', '#9DB89A', '#63A8B0', '#DE8FA3'];
  var FLASHCARD_DEFAULT_COLOR = FLASHCARD_COLORS[0];

  function cleanText(v, cap) {
    return String(v == null ? '' : v).trim().slice(0, cap || 2000);
  }
  /* A stored colour must be a plain #rrggbb (it is painted into
     styles); anything else falls back to a stable colour picked
     from the palette by the seed text, so old sets still get one. */
  function normalizeFlashcardColor(v, seed) {
    var hex = String(v == null ? '' : v).trim();
    if (/^#[0-9a-fA-F]{6}$/.test(hex)) return hex.toUpperCase();
    var text = String(seed || '');
    var hash = 0;
    for (var i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
    return FLASHCARD_COLORS[hash % FLASHCARD_COLORS.length];
  }
  function normalizeCards(cards) {
    if (!Array.isArray(cards)) return [];
    return cards.map(function (c) {
      var card = { front: cleanText(c && c.front), back: cleanText(c && c.back) };
      /* Manual vocabulary cards carry the four template fields; the
         front (word + pronunciation) and back (meaning + example)
         are derived when missing so the card still reads as a plain
         front/back card everywhere else. */
      var word = cleanText(c && c.word, 500);
      var pronunciation = cleanText(c && c.pronunciation, 500);
      var meaning = cleanText(c && c.meaning);
      var example = cleanText(c && c.example);
      if (word || pronunciation || meaning || example) {
        card.word = word;
        card.pronunciation = pronunciation;
        card.meaning = meaning;
        card.example = example;
        if (!card.front) {
          card.front = [word, pronunciation].filter(Boolean).join('\n');
        }
        if (!card.back) {
          card.back = [meaning, example].filter(Boolean).join('\n');
        }
      }
      return card;
    }).filter(function (c) { return c.front || c.back; }).slice(0, FLASHCARD_CARD_CAP);
  }
  function normalizeQuiz(quiz) {
    if (!Array.isArray(quiz)) return [];
    return quiz.map(function (q) {
      var choices = (Array.isArray(q && q.choices) ? q.choices : [])
        .map(function (c) { return cleanText(c, 500); })
        .filter(function (c) { return c; }).slice(0, 6);
      var answerIndex = Math.floor(Number(q && q.answerIndex));
      if (!isFinite(answerIndex) || answerIndex < 0 || answerIndex >= choices.length) {
        answerIndex = 0;
      }
      return {
        question: cleanText(q && q.question),
        choices: choices,
        answerIndex: answerIndex,
        explanation: cleanText(q && q.explanation),
      };
    }).filter(function (q) { return q.question && q.choices.length >= 2; }).slice(0, 50);
  }
  function normalizeFlashcardSet(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var cards = normalizeCards(raw.cards);
    var quiz = normalizeQuiz(raw.quiz);
    if (!cards.length && !quiz.length) return null;
    var createdAt = Number(raw.createdAt);
    var title = cleanText(raw.title, 200) || 'Flashcard set';
    var manual = raw.source === 'manual' || raw.scope === 'manual';
    return {
      id: cleanText(raw.id, 80) ||
        ('set-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9)),
      title: title,
      scope: manual ? 'manual' : (raw.scope === 'page' ? 'page' : 'notebook'),
      source: manual ? 'manual' : 'ai',
      folderId: cleanText(raw.folderId, 80) || null,
      color: normalizeFlashcardColor(raw.color, title),
      createdAt: isFinite(createdAt) && createdAt > 0 ? createdAt : Date.now(),
      cards: cards,
      quiz: quiz,
    };
  }
  function parseFlashcardSets(raw) {
    var parsed;
    try { parsed = JSON.parse(raw || '[]'); } catch (e) { return []; }
    if (!Array.isArray(parsed)) return [];
    return parsed.map(normalizeFlashcardSet)
      .filter(function (set) { return !!set; })
      .sort(function (a, b) { return b.createdAt - a.createdAt; })
      .slice(0, FLASHCARD_SET_CAP);
  }
  function normalizeFlashcardFolder(raw) {
    if (!raw || typeof raw !== 'object') return null;
    var name = cleanText(raw.name || raw.title, 120);
    if (!name) return null;
    var createdAt = Number(raw.createdAt);
    return {
      id: cleanText(raw.id, 80) ||
        ('folder-' + Date.now() + '-' + Math.random().toString(36).slice(2, 9)),
      name: name,
      color: normalizeFlashcardColor(raw.color, name),
      createdAt: isFinite(createdAt) && createdAt > 0 ? createdAt : Date.now(),
    };
  }
  function parseFlashcardFolders(raw) {
    var parsed;
    try { parsed = JSON.parse(raw || '[]'); } catch (e) { return []; }
    if (!Array.isArray(parsed)) return [];
    var seen = {};
    return parsed.map(normalizeFlashcardFolder)
      .filter(function (folder) {
        if (!folder || seen[folder.id]) return false;
        seen[folder.id] = true;
        return true;
      })
      .sort(function (a, b) { return a.createdAt - b.createdAt; })
      .slice(0, FLASHCARD_FOLDER_CAP);
  }
  function flashcardStorage() {
    try {
      if (typeof localStorage !== 'undefined') return localStorage;
    } catch (e) { /* private mode */ }
    return null;
  }
  function listFlashcardSets() {
    var store = flashcardStorage();
    if (!store) return [];
    try { return parseFlashcardSets(store.getItem(FLASHCARD_STORAGE_KEY)); }
    catch (e) { return []; }
  }
  function writeFlashcardSets(sets) {
    var store = flashcardStorage();
    if (!store) return false;
    try {
      store.setItem(FLASHCARD_STORAGE_KEY, JSON.stringify(sets.slice(0, FLASHCARD_SET_CAP)));
      return true;
    } catch (e) { return false; }
  }
  function listFlashcardFolders() {
    var store = flashcardStorage();
    if (!store) return [];
    try { return parseFlashcardFolders(store.getItem(FLASHCARD_FOLDER_STORAGE_KEY)); }
    catch (e) { return []; }
  }
  function writeFlashcardFolders(folders) {
    var store = flashcardStorage();
    if (!store) return false;
    try {
      store.setItem(FLASHCARD_FOLDER_STORAGE_KEY,
        JSON.stringify(folders.slice(0, FLASHCARD_FOLDER_CAP)));
      return true;
    } catch (e) { return false; }
  }
  function notifyFlashcardSetsChanged(count) {
    if (deps && typeof deps.onFlashcardSetsChanged === 'function') {
      try { deps.onFlashcardSetsChanged(count); } catch (e) { /* host */ }
    }
  }
  /* Sets in one folder (folderId null = loose sets), newest first.
     A folderId that no longer exists counts as loose, never lost. */
  function flashcardSetsInFolder(folderId, sets, folders) {
    var all = sets || listFlashcardSets();
    if (folderId) return all.filter(function (s) { return s.folderId === folderId; });
    var known = {};
    (folders || listFlashcardFolders()).forEach(function (f) { known[f.id] = true; });
    return all.filter(function (s) { return !s.folderId || !known[s.folderId]; });
  }
  function saveFlashcardSet(input) {
    var set = normalizeFlashcardSet(input);
    if (!set) return null;
    var sets = listFlashcardSets();
    var existing = sets.some(function (s) { return s.id === set.id; });
    /* Refuse rather than silently dropping the oldest set / an
       11th set in a folder: the caller tells the owner instead. */
    if (!existing && sets.length >= FLASHCARD_SET_CAP) return null;
    if (set.folderId &&
        flashcardSetsInFolder(set.folderId, sets).filter(function (s) {
          return s.id !== set.id;
        }).length >= FLASHCARD_FOLDER_SET_CAP) return null;
    sets = sets.filter(function (s) { return s.id !== set.id; });
    sets.unshift(set);
    if (!writeFlashcardSets(sets)) return null;
    notifyFlashcardSetsChanged(listFlashcardSets().length);
    return set;
  }
  function deleteFlashcardSet(id) {
    var sets = listFlashcardSets();
    var next = sets.filter(function (s) { return s.id !== id; });
    if (next.length === sets.length) return false;
    var ok = writeFlashcardSets(next);
    if (ok) notifyFlashcardSetsChanged(next.length);
    return ok;
  }
  function createFlashcardFolder(name) {
    var folders = listFlashcardFolders();
    if (folders.length >= FLASHCARD_FOLDER_CAP) return null;
    var folder = normalizeFlashcardFolder({
      name: name,
      color: FLASHCARD_COLORS[folders.length % FLASHCARD_COLORS.length],
    });
    if (!folder) return null;
    folders.push(folder);
    if (!writeFlashcardFolders(folders)) return null;
    return folder;
  }
  function renameFlashcardFolder(id, name) {
    var clean = cleanText(name, 120);
    if (!clean) return null;
    var folders = listFlashcardFolders();
    var folder = null;
    folders.forEach(function (f) { if (f.id === id) folder = f; });
    if (!folder) return null;
    folder.name = clean;
    if (!writeFlashcardFolders(folders)) return null;
    return folder;
  }
  /* Deleting a folder never deletes its sets: they become loose. */
  function deleteFlashcardFolder(id) {
    var folders = listFlashcardFolders();
    var next = folders.filter(function (f) { return f.id !== id; });
    if (next.length === folders.length) return null;
    var sets = listFlashcardSets();
    var moved = 0;
    sets.forEach(function (s) {
      if (s.folderId === id) { s.folderId = null; moved++; }
    });
    if (moved && !writeFlashcardSets(sets)) return null;
    if (!writeFlashcardFolders(next)) return null;
    return { deleted: true, moved: moved };
  }

  /* ---------------- manual set template ----------------
     One card = exactly 4 lines, cards split by a blank line:
       word
       pronunciation
       meaning
       example
       <blank line>
       next word
       ...
     Returns {cards, errors, warnings, ok}; every error/warning
     names the 1-based line it is about so the owner can fix the
     exact line. Cards with a wrong line count are left out of
     `cards` (and block saving) instead of being guessed at. */
  function parseFlashcardTemplate(text) {
    var errors = [];
    var warnings = [];
    var cards = [];
    var blocks = [];
    var block = [];
    String(text == null ? '' : text).replace(/\r\n?/g, '\n')
      .split('\n').forEach(function (raw, i) {
        var line = raw.trim();
        if (!line) {
          if (block.length) { blocks.push(block); block = []; }
          return;
        }
        block.push({ line: i + 1, text: line });
      });
    if (block.length) blocks.push(block);
    if (!blocks.length) {
      errors.push({ line: 1, message: 'No cards yet — type at least one card: ' +
        '4 lines (word / pronunciation / meaning / example).' });
      return { cards: cards, errors: errors, warnings: warnings, ok: false };
    }
    if (blocks.length > FLASHCARD_CARD_CAP) {
      errors.push({ line: blocks[FLASHCARD_CARD_CAP][0].line,
        message: 'Too many cards — a set holds at most ' + FLASHCARD_CARD_CAP +
          ' cards. Split the rest into another set.' });
    }
    var seenWords = {};
    blocks.slice(0, FLASHCARD_CARD_CAP).forEach(function (lines, idx) {
      var first = lines[0].line;
      var last = lines[lines.length - 1].line;
      if (lines.length !== 4) {
        errors.push({ line: first, endLine: last, card: idx + 1,
          message: 'Card ' + (idx + 1) + ' (line' + (first === last ? ' ' + first :
            's ' + first + '–' + last) + ') has ' + lines.length +
            (lines.length === 1 ? ' line' : ' lines') +
            ' — each card needs exactly 4 lines: word / pronunciation / ' +
            'meaning / example, then a blank line before the next card.' });
        return;
      }
      var word = lines[0].text;
      var key = word.toLowerCase();
      if (seenWords[key]) {
        warnings.push({ line: first, card: idx + 1,
          message: 'Card ' + (idx + 1) + ' (line ' + first + '): “' + word +
            '” already appears on line ' + seenWords[key] + '.' });
      } else {
        seenWords[key] = first;
      }
      cards.push({
        word: word,
        pronunciation: lines[1].text,
        meaning: lines[2].text,
        example: lines[3].text,
        front: word + '\n' + lines[1].text,
        back: lines[2].text + '\n' + lines[3].text,
      });
    });
    return { cards: cards, errors: errors, warnings: warnings,
      ok: !errors.length && cards.length > 0 };
  }
  /* Add a hand-typed set into a folder. Returns {set} on success or
     {error, errors?} with a message the UI can show as-is. */
  function addManualFlashcardSet(input) {
    input = input || {};
    var folderId = cleanText(input.folderId, 80) || null;
    if (folderId && !listFlashcardFolders().some(function (f) { return f.id === folderId; })) {
      return { error: 'That folder no longer exists — go back and pick a folder again.' };
    }
    if (folderId &&
        flashcardSetsInFolder(folderId).length >= FLASHCARD_FOLDER_SET_CAP) {
      return { error: 'This folder already holds ' + FLASHCARD_FOLDER_SET_CAP +
        ' sets — make a new folder for more.' };
    }
    var parsed = parseFlashcardTemplate(input.text);
    if (!parsed.ok) {
      return { error: 'Fix the highlighted lines first, then save.', errors: parsed.errors };
    }
    var set = saveFlashcardSet({
      title: cleanText(input.title, 200) || 'Vocabulary set',
      scope: 'manual', source: 'manual',
      folderId: folderId,
      color: input.color,
      cards: parsed.cards, quiz: [],
    });
    if (!set) return { error: 'Could not save the set on this Mac — storage may be full.' };
    return { set: set, warnings: parsed.warnings };
  }

  /* ---------------- small helpers ---------------- */
  function el(tag, cls, text) { return deps.el(tag, cls, text); }
  function notebook() { return deps.getNotebook(); }
  function notebookTitle(nb) { return (nb && nb.meta && nb.meta.title) || 'Notebook'; }

  async function copyText(text, label) {
    try {
      await navigator.clipboard.writeText(text);
      deps.toast((label || 'Text') + ' copied ');
    } catch (e) {
      var ta = document.createElement('textarea');
      ta.value = text; document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); deps.toast((label || 'Text') + ' copied '); }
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
    box.appendChild(el('p', null, ' ' + (err && err.message ? err.message : String(err))));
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
    var btn = el('button', 'pill-btn solid', ' Recognize this page first');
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
       'This page looks empty — write something first, then recognize it. '));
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
      result.appendChild(el('h4', 'ai-heading', ' Recognized text'));
      result.appendChild(el('p', 'muted small',
       'Saved with this page, so Summarize, Ask and Flashcards can use it. You can edit it before copying or inserting.'));
      var area = el('textarea', 'ai-textarea');
      area.rows = 10; area.value = text;
      result.appendChild(area);
      var row = el('div', 'row-gap ai-actions');
      var copyBtn = el('button', 'pill-btn', ' Copy text');
      copyBtn.onclick = function () { copyText(area.value, 'Recognized text'); };
      var insertBtn = el('button', 'pill-btn solid', 'Insert as text box on page');
      insertBtn.onclick = function () {
        var edited = area.value.trim();
        if (!edited) { deps.toast('Nothing to insert — the text is empty'); return; }
        deps.onRecognized(edited);
        deps.insertTextBox(edited);
        deps.toast('Inserted as a text box ');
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
       ' Summary — ' + (scope === 'page' ? 'this page' : 'whole notebook')));
      var body = el('div', 'ai-rich');
      renderRichText(body, out.text);
      result.appendChild(body);
      var row = el('div', 'row-gap ai-actions');
      var copyBtn = el('button', 'pill-btn', ' Copy summary');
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
    result.appendChild(el('h4', 'ai-heading', ' Ask about “' + notebookTitle(nb) + '”'));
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
      bubble('model', 'Hi! Ask me anything about this notebook — definitions, explanations, or a quick recap before your exam. ');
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
        var errBubble = bubble('model', ' ' + (err.message || String(err)));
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
      var saved = saveFlashcardSet({
        title: notebookTitle(nb), scope: scope,
        cards: out.cards || [], quiz: out.quiz || [],
      });
      renderStudy(result, out.cards || [], out.quiz || [], { saved: !!saved });
    } catch (err) {
      showError(result, err, function () { runFlashcards(result, actionBtns); });
    } finally {
      setBusy(false, actionBtns);
    }
  }

  function renderStudy(result, cards, quiz, opts) {
    opts = opts || {};
    var mode = cards.length ? 'cards' : 'quiz';
    var cardIdx = 0, flipped = false;
    var quizIdx = 0, score = 0, answered = false;

    result.innerHTML = '';
    if (opts.saved) {
      result.appendChild(el('p', 'muted small ai-saved-note',
       'Saved to Flashcard sets (Loose sets) — find it on the book stack on your desk. '));
    }
    var tabs = el('div', 'row-gap ai-actions');
    var cardsTab = el('button', 'choice', ' Flashcards (' + cards.length + ')');
    var quizTab = el('button', 'choice', ' Quiz (' + quiz.length + ')');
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
      var back = el('div', 'ai-flip-face ai-flip-back');
      if (opts.color) {
        /* The set's chosen colour tints both faces. */
        front.style.borderColor = opts.color;
        back.style.borderColor = opts.color;
        front.style.background =
          'linear-gradient(150deg, ' + opts.color + '40, var(--card))';
        back.style.background =
          'linear-gradient(150deg, ' + opts.color + '59, var(--accent-soft))';
      }
      if (card.word || card.meaning) {
        /* Vocabulary card: front = word + pronunciation,
           back = meaning + example. */
        front.appendChild(el('span', 'ai-flip-label', 'Word'));
        front.appendChild(el('p', 'ai-card-word', card.word || card.front));
        if (card.pronunciation) {
          front.appendChild(el('span', 'ai-card-pron', card.pronunciation));
        }
        front.appendChild(el('span', 'muted small', 'Click to flip ↻'));
        back.appendChild(el('span', 'ai-flip-label', 'Meaning'));
        back.appendChild(el('p', null, card.meaning || card.back));
        if (card.example) {
          back.appendChild(el('p', 'ai-card-example', card.example));
        }
      } else {
        front.appendChild(el('span', 'ai-flip-label', 'Question'));
        front.appendChild(el('p', null, card.front));
        front.appendChild(el('span', 'muted small', 'Click to flip ↻'));
        back.appendChild(el('span', 'ai-flip-label', 'Answer'));
        back.appendChild(el('p', null, card.back));
      }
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
      var shuffle = el('button', 'pill-btn', ' Shuffle');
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
        done.appendChild(el('h4', 'ai-heading', ' Quiz finished'));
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
          correct ? ' Correct!' : (picked < 0 ? ' Here is the answer.' : ' Not quite.')));
        if (q.explanation) feedback.appendChild(el('p', 'muted', q.explanation));
        var nextBtn = el('button', 'pill-btn solid',
          quizIdx >= quiz.length - 1 ? 'See my score' : 'Next question ›');
        nextBtn.onclick = function () { quizIdx++; answered = false; render(); };
        feedback.appendChild(nextBtn);
      }
    }
    render();
  }

  /* ---------------- Flashcard sets library ----------------
     Opened from the book/card stack on the desk. Folders ("books")
     hold ~10 sets each; loose sets (AI-made, or from a deleted
     folder) get their own shelf so nothing is hidden. Inside a
     folder the owner adds a set by hand (template + colour), and
     Study re-opens the flip cards + quiz. */
  function flashcardSetMeta(set) {
    var parts = [];
    if (set.cards.length) parts.push(set.cards.length + (set.cards.length === 1 ? ' card' : ' cards'));
    if (set.quiz.length) parts.push(set.quiz.length + (set.quiz.length === 1 ? ' quiz question' : ' quiz questions'));
    parts.push(set.source === 'manual' ? 'added by you' :
      (set.scope === 'page' ? 'AI · from one page' : 'AI · whole notebook'));
    parts.push(new Date(set.createdAt).toLocaleDateString('en-GB',
      { day: 'numeric', month: 'short', year: 'numeric' }));
    return parts.join(' · ');
  }
  var FLASHCARD_TEMPLATE_EXAMPLE =
    'apple\n/AP-uhl/\na round fruit with red or green skin\n' +
    'She eats an apple every morning.\n\n' +
    'library\n/LY-brer-ee/\na place where you can borrow books\n' +
    'The library closes at nine tonight.';
  function openFlashcardLibrary() {
    var modal = deps.openModal(' Flashcard sets',
     'Folders on your desk, each holding about ' + FLASHCARD_FOLDER_SET_CAP +
     ' sets. Open a folder to study or add a set of your own.', true);
    var close = el('button', 'pill-btn', '← Back to room');
    close.onclick = deps.closeModal;
    modal.actions.appendChild(close);

    function shortLabel(name) {
      return name.length > 26 ? name.slice(0, 25) + '…' : name;
    }
    function folderById(id) {
      var found = null;
      listFlashcardFolders().forEach(function (f) { if (f.id === id) found = f; });
      return found;
    }
    function headRow(backLabel, onBack, titleText, metaText, color) {
      var head = el('div', 'row-gap ai-actions study-head');
      var back = el('button', 'pill-btn', backLabel);
      back.onclick = onBack;
      head.appendChild(back);
      if (color) {
        var dot = el('span', 'study-color-dot');
        dot.style.background = color;
        head.appendChild(dot);
      }
      head.appendChild(el('b', 'study-head-title', titleText));
      if (metaText) head.appendChild(el('span', 'muted small', metaText));
      return head;
    }

    /* ----- shelf of folders ----- */
    function renderFolders(showNewFolder) {
      modal.body.innerHTML = '';
      var folders = listFlashcardFolders();
      var sets = listFlashcardSets();
      var loose = flashcardSetsInFolder(null, sets, folders);

      var toolbar = el('div', 'row-gap ai-actions');
      var newFolderBtn = el('button', 'pill-btn solid', '+ New folder');
      toolbar.appendChild(newFolderBtn);
      toolbar.appendChild(el('span', 'muted small',
        folders.length + (folders.length === 1 ? ' folder' : ' folders') +
        ' · ' + sets.length + (sets.length === 1 ? ' set' : ' sets')));
      modal.body.appendChild(toolbar);

      var formSlot = el('div');
      modal.body.appendChild(formSlot);
      function showFolderForm() {
        formSlot.innerHTML = '';
        var form = el('div', 'study-inline-form');
        var input = el('input', 'study-name-input');
        input.type = 'text';
        input.placeholder = 'Folder name, e.g. English for IT';
        input.maxLength = 120;
        var create = el('button', 'pill-btn solid', 'Create folder');
        var cancel = el('button', 'pill-btn', 'Cancel');
        var error = el('p', 'study-form-error hidden');
        function submit() {
          var folder = createFlashcardFolder(input.value);
          if (!folder) {
            error.textContent = input.value.trim()
              ? 'Could not create the folder — you may already have ' +
                FLASHCARD_FOLDER_CAP + ' folders.'
              : 'Give the folder a name first.';
            error.classList.remove('hidden');
            input.focus();
            return;
          }
          deps.toast('Folder “' + folder.name + '” created');
          renderFolder(folder.id);
        }
        create.onclick = submit;
        cancel.onclick = function () { formSlot.innerHTML = ''; };
        input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') submit();
          if (e.key === 'Escape') formSlot.innerHTML = '';
        });
        form.append(input, create, cancel);
        formSlot.append(form, error);
        input.focus();
      }
      newFolderBtn.onclick = showFolderForm;

      if (!folders.length && !loose.length) {
        var empty = el('div', 'ai-empty study-empty');
        empty.appendChild(el('p', null, 'No flashcard sets yet. '));
        empty.appendChild(el('p', 'muted',
         'Make a folder above, then add your own set inside it — or open a ' +
         'notebook, tap  AI, then “Flashcards & quiz” and the AI set will ' +
         'be saved here under Loose sets.'));
        modal.body.appendChild(empty);
        if (showNewFolder) showFolderForm();
        return;
      }

      var grid = el('div', 'study-folder-grid');
      folders.forEach(function (folder) {
        var count = flashcardSetsInFolder(folder.id, sets, folders).length;
        var card = el('button', 'study-folder-card');
        card.type = 'button';
        var spine = el('span', 'study-folder-spine');
        spine.style.background = folder.color;
        var text = el('span', 'study-folder-text');
        text.appendChild(el('b', null, folder.name));
        text.appendChild(el('small', 'muted',
          count + ' / ' + FLASHCARD_FOLDER_SET_CAP + ' sets'));
        card.append(spine, text);
        card.onclick = function () { renderFolder(folder.id); };
        grid.appendChild(card);
      });
      if (loose.length) {
        var looseCard = el('button', 'study-folder-card study-folder-loose');
        looseCard.type = 'button';
        var looseSpine = el('span', 'study-folder-spine');
        looseSpine.style.background = 'var(--border)';
        var looseText = el('span', 'study-folder-text');
        looseText.appendChild(el('b', null, 'Loose sets'));
        looseText.appendChild(el('small', 'muted', loose.length +
          (loose.length === 1 ? ' set' : ' sets') +
          ' · AI-made, or from a deleted folder'));
        looseCard.append(looseSpine, looseText);
        looseCard.onclick = function () { renderFolder(null); };
        grid.appendChild(looseCard);
      }
      modal.body.appendChild(grid);
      if (showNewFolder) showFolderForm();
    }

    /* ----- one folder (folderId null = Loose sets) ----- */
    function renderFolder(folderId) {
      modal.body.innerHTML = '';
      var folder = folderId ? folderById(folderId) : null;
      if (folderId && !folder) { renderFolders(); return; }
      var sets = flashcardSetsInFolder(folderId);
      var full = !!folder && sets.length >= FLASHCARD_FOLDER_SET_CAP;
      modal.body.appendChild(headRow('‹ All folders', function () { renderFolders(); },
        folder ? folder.name : 'Loose sets',
        folder ? sets.length + ' / ' + FLASHCARD_FOLDER_SET_CAP + ' sets'
               : sets.length + (sets.length === 1 ? ' set' : ' sets'),
        folder ? folder.color : null));

      var actions = el('div', 'row-gap ai-actions');
      if (folder) {
        var newSet = el('button', 'pill-btn solid', '+ New set');
        newSet.disabled = full;
        newSet.onclick = function () { renderNewSet(folder.id); };
        actions.appendChild(newSet);
        if (full) {
          actions.appendChild(el('span', 'muted small',
            'This folder is full (' + FLASHCARD_FOLDER_SET_CAP +
            ' sets) — make a new folder for more.'));
        }
        var rename = el('button', 'pill-btn', 'Rename folder');
        rename.onclick = function () { showRenameForm(); };
        var delFolder = el('button', 'pill-btn danger', 'Delete folder');
        delFolder.onclick = function () {
          var msg = sets.length
            ? 'Delete the folder “' + folder.name + '”? Its ' + sets.length +
              (sets.length === 1 ? ' set moves' : ' sets move') +
              ' to Loose sets — no cards are deleted.'
            : 'Delete the empty folder “' + folder.name + '”?';
          if (typeof window !== 'undefined' && window.confirm &&
              !window.confirm(msg)) return;
          var out = deleteFlashcardFolder(folder.id);
          if (!out) { deps.toast('Could not delete the folder'); return; }
          deps.toast(out.moved
            ? 'Folder deleted — ' + out.moved +
              (out.moved === 1 ? ' set is' : ' sets are') + ' in Loose sets'
            : 'Folder deleted');
          renderFolders();
        };
        actions.append(rename, delFolder);
      } else {
        actions.appendChild(el('span', 'muted small',
          'AI-made sets live here. Add your own sets inside a folder.'));
      }
      modal.body.appendChild(actions);

      var formSlot = el('div');
      modal.body.appendChild(formSlot);
      function showRenameForm() {
        formSlot.innerHTML = '';
        var form = el('div', 'study-inline-form');
        var input = el('input', 'study-name-input');
        input.type = 'text';
        input.value = folder.name;
        input.maxLength = 120;
        var save = el('button', 'pill-btn solid', 'Save name');
        var cancel = el('button', 'pill-btn', 'Cancel');
        var error = el('p', 'study-form-error hidden');
        function submit() {
          if (!renameFlashcardFolder(folder.id, input.value)) {
            error.textContent = 'Give the folder a name first.';
            error.classList.remove('hidden');
            input.focus();
            return;
          }
          deps.toast('Folder renamed');
          renderFolder(folder.id);
        }
        save.onclick = submit;
        cancel.onclick = function () { formSlot.innerHTML = ''; };
        input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') submit();
          if (e.key === 'Escape') formSlot.innerHTML = '';
        });
        form.append(input, save, cancel);
        formSlot.append(form, error);
        input.focus();
        input.select();
      }

      if (!sets.length) {
        var empty = el('div', 'ai-empty study-empty');
        empty.appendChild(el('p', null, folder
          ? 'This folder is empty. Tap “+ New set” and type your cards ' +
            'with the template — word, pronunciation, meaning, example.'
          : 'No loose sets right now.'));
        modal.body.appendChild(empty);
        return;
      }
      var list = el('div', 'study-set-list');
      sets.forEach(function (set) {
        var row = el('div', 'study-set-row');
        var spine = el('span', 'study-set-spine');
        spine.style.background = set.color;
        var grow = el('div', 'grow');
        grow.appendChild(el('b', null, set.title));
        grow.appendChild(el('small', 'muted', flashcardSetMeta(set)));
        var study = el('button', 'pill-btn solid', 'Study');
        study.onclick = function () { renderSet(set, folderId); };
        var del = el('button', 'pill-btn danger', 'Delete');
        del.onclick = function () {
          if (typeof window !== 'undefined' && window.confirm &&
              !window.confirm('Delete the flashcard set “' + set.title + '”?')) return;
          deleteFlashcardSet(set.id);
          deps.toast('Flashcard set deleted');
          renderFolder(folderId);
        };
        row.append(spine, grow, study, del);
        list.appendChild(row);
      });
      modal.body.appendChild(list);
    }

    /* ----- add a set by hand, inside a folder ----- */
    function renderNewSet(folderId) {
      var folder = folderById(folderId);
      if (!folder) { renderFolders(); return; }
      modal.body.innerHTML = '';
      modal.body.appendChild(headRow('‹ ' + shortLabel(folder.name),
        function () { renderFolder(folder.id); },
        'New set', 'in “' + folder.name + '”', folder.color));

      var titleInput = el('input', 'study-name-input study-set-title');
      titleInput.type = 'text';
      titleInput.placeholder = 'Set title, e.g. Topic 1 — Computer types';
      titleInput.maxLength = 200;
      modal.body.appendChild(el('label', 'ai-setting-label', 'Set title'));
      modal.body.appendChild(titleInput);

      var color = FLASHCARD_DEFAULT_COLOR;
      modal.body.appendChild(el('label', 'ai-setting-label', 'Set colour'));
      var colorRow = el('div', 'color-row study-color-row');
      modal.body.appendChild(colorRow);
      function paintColors() {
        colorRow.innerHTML = '';
        FLASHCARD_COLORS.forEach(function (hex) {
          var b = el('button', 'swatch' + (hex === color ? ' active' : ''));
          b.type = 'button';
          b.style.setProperty('--sw', hex);
          b.title = hex;
          b.setAttribute('aria-label', 'Colour ' + hex);
          b.onclick = function () { color = hex; paintColors(); paintPreview(); };
          colorRow.appendChild(b);
        });
        var custom = el('input', 'swatch-input');
        custom.type = 'color';
        custom.value = color;
        custom.title = 'Custom colour';
        custom.oninput = function () { color = custom.value.toUpperCase(); paintPreview(); };
        colorRow.appendChild(custom);
      }
      paintColors();

      var guide = el('div', 'study-template-guide');
      guide.appendChild(el('b', null, 'Template — one card is 4 lines, ' +
        'then a blank line before the next card:'));
      var guideList = el('ol', 'study-template-lines');
      ['Word', 'Pronunciation (e.g. /AP-uhl/ — IPA works too)', 'Meaning', 'Example sentence']
        .forEach(function (line) { guideList.appendChild(el('li', null, line)); });
      guide.appendChild(guideList);
      guide.appendChild(el('p', 'muted small',
        'Front of the card: word + pronunciation. Back: meaning + example. ' +
        'Leave exactly one blank line between cards.'));
      var examplePre = el('pre', 'study-template-example', FLASHCARD_TEMPLATE_EXAMPLE);
      guide.appendChild(examplePre);
      var insertExample = el('button', 'pill-btn', 'Insert this example');
      guide.appendChild(insertExample);
      modal.body.appendChild(guide);

      var area = el('textarea', 'ai-textarea study-template-input');
      area.rows = 10;
      area.spellcheck = false;
      area.placeholder = FLASHCARD_TEMPLATE_EXAMPLE;
      modal.body.appendChild(el('label', 'ai-setting-label', 'Your cards'));
      modal.body.appendChild(area);
      insertExample.onclick = function () {
        area.value = FLASHCARD_TEMPLATE_EXAMPLE;
        paintPreview();
        area.focus();
      };

      var preview = el('div', 'study-template-preview');
      modal.body.appendChild(preview);

      var saveRow = el('div', 'row-gap ai-actions');
      var save = el('button', 'pill-btn solid', 'Save set');
      var cancel = el('button', 'pill-btn', 'Cancel');
      cancel.onclick = function () { renderFolder(folder.id); };
      saveRow.append(save, cancel);
      modal.body.appendChild(saveRow);

      function paintPreview() {
        var parsed = parseFlashcardTemplate(area.value);
        preview.innerHTML = '';
        if (!area.value.trim()) {
          preview.appendChild(el('p', 'muted small',
            'Preview: type or paste your cards above and they will appear here.'));
        } else {
          parsed.errors.forEach(function (err) {
            preview.appendChild(el('p', 'study-template-error',
              'Line ' + err.line + ': ' + err.message));
          });
          parsed.warnings.forEach(function (warn) {
            preview.appendChild(el('p', 'study-template-warning',
              'Line ' + warn.line + ': ' + warn.message));
          });
          if (parsed.cards.length) {
            preview.appendChild(el('p', 'study-template-count',
              parsed.cards.length + (parsed.cards.length === 1 ? ' card' : ' cards') +
              ' ready' + (parsed.errors.length ? ' — fix the lines above to save.' : '.')));
            var mini = el('div', 'study-preview-list');
            parsed.cards.slice(0, 5).forEach(function (card) {
              var row = el('div', 'study-preview-row');
              row.style.borderLeftColor = color;
              var front = el('span', 'study-preview-front');
              front.appendChild(el('b', null, card.word));
              front.appendChild(el('small', 'muted', card.pronunciation));
              var back = el('span', 'study-preview-back');
              back.appendChild(el('span', null, card.meaning));
              back.appendChild(el('small', 'muted', card.example));
              row.append(front, back);
              mini.appendChild(row);
            });
            if (parsed.cards.length > 5) {
              mini.appendChild(el('p', 'muted small',
                '…and ' + (parsed.cards.length - 5) + ' more.'));
            }
            preview.appendChild(mini);
          }
        }
        save.disabled = !parsed.ok || !titleInput.value.trim();
        save.title = !titleInput.value.trim()
          ? 'Give the set a title first'
          : (parsed.ok ? '' : 'Fix the template lines first');
        return parsed;
      }
      area.addEventListener('input', paintPreview);
      titleInput.addEventListener('input', paintPreview);
      paintPreview();
      save.onclick = function () {
        var out = addManualFlashcardSet({
          title: titleInput.value, color: color,
          folderId: folder.id, text: area.value,
        });
        if (!out.set) {
          deps.toast(out.error || 'Could not save the set');
          paintPreview();
          return;
        }
        deps.toast('Set “' + out.set.title + '” saved in “' + folder.name + '”');
        renderFolder(folder.id);
      };
      titleInput.focus();
    }

    function renderSet(set, folderId) {
      modal.body.innerHTML = '';
      var folder = folderId ? folderById(folderId) : null;
      modal.body.appendChild(headRow(
        folder ? '‹ ' + shortLabel(folder.name) : '‹ Loose sets',
        function () { renderFolder(folderId); },
        set.title, flashcardSetMeta(set), set.color));
      var stage = el('div');
      modal.body.appendChild(stage);
      renderStudy(stage, set.cards.slice(), set.quiz.slice(), { color: set.color });
    }
    renderFolders();
    return modal;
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
    if (!nb) { deps.toast('Open a notebook first, then tap  AI'); return; }
    var modal = deps.openModal(' AI tools',
     'Your notes are sent to your AI provider only when you press an AI button — nothing leaves this Mac in the background. Provider, endpoint and model live in Settings → AI.', true);

    var banner = el('div', 'ai-banner muted small', 'Checking AI setup…');
    modal.body.appendChild(banner);

    var TABS = [
      { id: 'recognize', label: ' Recognize handwriting',
        desc: 'Transcribe the handwriting on the current page into text you can copy or insert as a text box. The recognized text is saved with the page, so the other tools can use it.',
        action: ' Recognize this page',
        run: function (result, btns) { runRecognize(result, btns); } },
      { id: 'summarize', label: ' Summarize', scope: true,
        desc: 'A short summary with the key points, from the text on this page or in the whole notebook (recognized handwriting counts).',
        action: ' Summarize',
        run: function (result, btns) { runSummarize(result, btns); } },
      { id: 'ask', label: ' Ask a question',
        desc: 'Chat about this notebook — definitions, explanations, or a quick recap before your exam. Answers use the text in the whole notebook.',
        action: null, run: null },
      { id: 'flashcards', label: ' Flashcards & quiz', scope: true,
        desc: 'Flip-card flashcards and a multiple-choice quiz made from this page or the whole notebook.',
        action: ' Make flashcards & quiz',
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
        // Model name up front in the dialog header area, so it is
        // always clear which model will answer.
        banner.textContent = ' Model: ' + (status.model || 'flash') +
         ' (' + (status.providerLabel || 'Gemini') + ') — AI is ready ';
        banner.classList.add('ai-banner-ok', 'ai-banner-model');
      } else {
        configured = false;
        banner.textContent = 'AI isn’t set up yet — ask Mie to set it up for you, or add an API key in Settings → AI ';
        banner.classList.add('ai-banner-warn');
        // Disable only the actions, never the tabs: every tab still
        // opens and explains itself.
        actionBtns.forEach(function (b) { b.disabled = true; });
        if (!panels.ask.panel.classList.contains('hidden')) renderAsk();
      }
    } catch (err) {
      configured = false;
      banner.textContent = ' ' + (err.message || String(err));
      banner.classList.add('ai-banner-warn');
      actionBtns.forEach(function (b) { b.disabled = true; });
    }
  }

  /* ---------------- Settings section ----------------
     Zero setup required from the owner (Mie provisions the Gemini
     key; defaults just work). This section additionally allows:
     provider (Gemini / Claude / OpenAI-compatible), API endpoint,
     model (dropdown + free-text custom), and API key. The saved key
     is never shown — the field only replaces it, blank keeps it.
     The model in use is shown prominently in a card at the top of
     the section and updates live as provider/model/key are edited,
     so entering a key always shows which model it will run. */
  var FALLBACK_PROVIDERS = {
    gemini: { label: 'Gemini', defaultEndpoint: 'https://generativelanguage.googleapis.com/v1beta',
      defaultModel: 'gemini-3.5-flash',
      modelOptions: ['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'] },
    claude: { label: 'Claude (Anthropic)', defaultEndpoint: 'https://api.anthropic.com/v1',
      defaultModel: 'claude-sonnet-4-5',
      modelOptions: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-5', 'claude-sonnet-4-6'] },
    openai: { label: 'OpenAI-compatible', defaultEndpoint: 'https://api.openai.com/v1',
      defaultModel: 'gpt-4o-mini',
      modelOptions: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o4-mini'] },
  };

  function renderSettingsSection(container) {
    var status = null; // last status from main (never contains a key)
    var provider = 'gemini';

    var wrap = el('div', 'ai-settings');
    var head = el('div', 'settings-row');
    var headText = el('div', 'grow');
    headText.appendChild(el('b', null, ' AI'));
    var statusLine = el('div', 'muted small', 'Checking AI setup…');
    headText.appendChild(statusLine);
    headText.appendChild(el('div', 'muted small',
     'Privacy: your notes are sent to your AI provider only when you press an AI button. ' +
     'Nothing is sent in the background, the key stays on this Mac, and it is left out of library backups.'));
    head.appendChild(headText);
    wrap.appendChild(head);

    /* Prominent current-model card: the exact model name AI tools
       will use, live-updated while editing (see paintCurrentModel). */
    var modelCard = el('div', 'ai-current-model');
    modelCard.appendChild(el('div', 'ai-current-model-label', 'Current model'));
    var modelCardName = el('div', 'ai-current-model-name', '…');
    var modelCardSub = el('div', 'muted small', '');
    modelCard.append(modelCardName, modelCardSub);
    wrap.appendChild(modelCard);

    function field(labelText, control, hint) {
      var row = el('div', 'ai-setting-field');
      row.appendChild(el('label', 'ai-setting-label', labelText));
      row.appendChild(control);
      if (hint) row.appendChild(el('div', 'muted small', hint));
      wrap.appendChild(row);
      return row;
    }

    /* Provider choice */
    var providerRow = el('div', 'row-gap ai-provider-row');
    var providerBtns = {};
    ['gemini', 'claude', 'openai'].forEach(function (name) {
      var btn = el('button', 'choice', FALLBACK_PROVIDERS[name].label);
      btn.type = 'button';
      btn.onclick = function () { selectProvider(name, true); };
      providerBtns[name] = btn;
      providerRow.appendChild(btn);
    });
    field('Provider', providerRow,
     'Gemini is set up for you by Mie. Claude uses an Anthropic API key (console.anthropic.com). ' +
     'OpenAI-compatible works with OpenAI, OpenRouter, Ollama, LM Studio and similar endpoints.');

    /* Endpoint */
    var endpointInput = el('input', 'ai-setting-input');
    endpointInput.type = 'url';
    endpointInput.autocomplete = 'off';
    endpointInput.spellcheck = false;
    field('API endpoint (base URL)', endpointInput,
     'Leave as the default unless your provider gave you a different base URL.');

    /* Model: dropdown of sensible defaults + custom free text */
    var modelSelect = el('select', 'ai-setting-input');
    var customModelInput = el('input', 'ai-setting-input ai-custom-model hidden');
    customModelInput.type = 'text';
    customModelInput.autocomplete = 'off';
    customModelInput.spellcheck = false;
    customModelInput.placeholder = 'Custom model id, e.g. qwen2.5-vl:7b';
    var modelBox = el('div', 'ai-model-box');
    modelBox.append(modelSelect, customModelInput);
    field('Model', modelBox,
     'Handwriting recognition needs a vision-capable model. Pick “Custom model…” to type any model id your provider offers.');
    modelSelect.onchange = function () {
      customModelInput.classList.toggle('hidden', modelSelect.value !== '__custom__');
      if (modelSelect.value === '__custom__') customModelInput.focus();
      paintCurrentModel();
    };
    customModelInput.addEventListener('input', paintCurrentModel);

    /* API key (replace-only; never echoed back) */
    var keyInput = el('input', 'ai-setting-input');
    keyInput.type = 'password';
    keyInput.autocomplete = 'off';
    var keyHint = el('div', 'muted small',
     'Stored only on this Mac. Leave blank to keep the saved key. Local endpoints (Ollama / LM Studio) usually need no key.');
    var keyField = field('API key', keyInput);
    keyField.appendChild(keyHint);
    keyInput.addEventListener('input', paintCurrentModel);

    var actions = el('div', 'row-gap ai-settings-actions');
    var saveBtn = el('button', 'pill-btn solid', 'Save AI settings');
    var removeBtn = el('button', 'pill-btn danger hidden', 'Remove key');
    actions.append(saveBtn, removeBtn);
    wrap.appendChild(actions);
    container.appendChild(wrap);

    function providers() {
      return (status && status.providers) || FALLBACK_PROVIDERS;
    }
    function savedFor(name) {
      var saved = status && status.saved && status.saved[name];
      var meta = providers()[name] || FALLBACK_PROVIDERS[name];
      return {
        endpoint: (saved && saved.endpoint) || meta.defaultEndpoint,
        model: (saved && saved.model) || meta.defaultModel,
        hasKey: !!(saved && saved.hasKey),
      };
    }
    function paintModelOptions(name, currentModel) {
      var meta = providers()[name] || FALLBACK_PROVIDERS[name];
      modelSelect.innerHTML = '';
      meta.modelOptions.forEach(function (m) {
        var opt = el('option', null, m + (m === meta.defaultModel ? ' (default)' : ''));
        opt.value = m;
        modelSelect.appendChild(opt);
      });
      var custom = el('option', null, 'Custom model…');
      custom.value = '__custom__';
      modelSelect.appendChild(custom);
      if (meta.modelOptions.indexOf(currentModel) >= 0) {
        modelSelect.value = currentModel;
        customModelInput.value = '';
        customModelInput.classList.add('hidden');
      } else {
        modelSelect.value = '__custom__';
        customModelInput.value = currentModel || '';
        customModelInput.classList.remove('hidden');
      }
    }
    function selectProvider(name, fromClick) {
      provider = name;
      Object.keys(providerBtns).forEach(function (n) {
        providerBtns[n].classList.toggle('selected', n === name);
      });
      var saved = savedFor(name);
      var meta = providers()[name] || FALLBACK_PROVIDERS[name];
      endpointInput.value = saved.endpoint;
      endpointInput.placeholder = meta.defaultEndpoint;
      paintModelOptions(name, saved.model);
      keyInput.value = '';
      keyInput.placeholder = saved.hasKey
        ? 'A key is saved — paste a new one to replace it'
        : 'Paste your ' + meta.label + ' API key…';
      removeBtn.classList.toggle('hidden', !saved.hasKey);
      customModelInput.placeholder = name === 'claude'
        ? 'Custom model id, e.g. claude-sonnet-4-5-20250929'
        : 'Custom model id, e.g. qwen2.5-vl:7b';
      keyHint.textContent = name === 'claude'
        ? 'Anthropic API key from console.anthropic.com (starts with sk-ant-). Stored only on this Mac; leave blank to keep the saved key.'
        : 'Stored only on this Mac. Leave blank to keep the saved key. Local endpoints (Ollama / LM Studio) usually need no key.';
      paintCurrentModel();
      if (fromClick) paintStatusLine();
    }
    /* The card always names the model the form currently selects;
       when that differs from what is saved it says so plainly and
       names the saved model too, so a key being entered is never
       ambiguous about which model it will run. */
    function paintCurrentModel() {
      var meta = providers()[provider] || FALLBACK_PROVIDERS[provider];
      var model = chosenModel() || meta.defaultModel;
      modelCardName.textContent = meta.label + ' · ' + model;
      var saved = savedFor(provider);
      var keyEntered = !!keyInput.value.trim();
      var isSavedSelection = !!status && status.provider === provider &&
        status.model === model && !keyEntered;
      if (isSavedSelection && status.configured) {
        modelCardSub.textContent = ' This is the model AI tools use' +
          (status.hasKey ? ' — API key saved.' : ' — local endpoint, no key needed.');
      } else if (isSavedSelection) {
        modelCardSub.textContent = 'Selected model — add an API key below and press Save AI settings to turn AI on.';
      } else if (keyEntered) {
        modelCardSub.textContent = 'Key entered for ' + meta.label + ' — press Save AI settings ' +
         'and AI tools will use ' + model + '.';
      } else if (status && status.configured) {
        modelCardSub.textContent = 'Not saved yet — press Save AI settings to use this model. ' +
         'Currently in use: ' + (status.providerLabel || 'Gemini') + ' · ' + status.model + '.';
      } else {
        modelCardSub.textContent = 'Press Save AI settings to use this model' +
          (saved.hasKey ? ' (a key is already saved for ' + meta.label + ').'
            : ' — add an API key below first.');
      }
    }
    function paintStatusLine() {
      if (!status) return;
      if (status.configured) {
        statusLine.textContent = 'AI is set up  (' + (status.providerLabel || 'Gemini') + ' · ' +
          status.model + ') — you don’t need to do anything here.';
      } else if (status.configProblem === 'unreadable' || status.configProblem === 'empty') {
        statusLine.textContent = ' Found an ai-config.json on this Mac but could not read a key from it — ask Mie to check it, or paste a key below.';
      } else if (status.configProblem === 'no-key') {
        statusLine.textContent = ' Found AI settings on this Mac but no API key in them — ask Mie to set it up, or paste a key below.';
      } else {
        statusLine.textContent = 'AI isn’t set up yet — ask Mie to set it up for you, or add an API key below ';
      }
    }
    function applyStatus(next) {
      status = next;
      selectProvider((next && next.provider) || 'gemini', false);
      paintStatusLine();
    }
    callAi('status').then(applyStatus).catch(function (err) {
      statusLine.textContent = ' ' + (err.message || String(err));
      selectProvider('gemini', false);
    });
    selectProvider('gemini', false);

    function chosenModel() {
      return modelSelect.value === '__custom__'
        ? customModelInput.value.trim()
        : modelSelect.value;
    }
    saveBtn.onclick = async function () {
      var model = chosenModel();
      if (!model) { deps.toast('Type a custom model id, or pick one from the list'); return; }
      saveBtn.disabled = true;
      try {
        var next = await callAi('setSettings', {
          provider: provider,
          endpoint: endpointInput.value.trim(),
          model: model,
          apiKey: keyInput.value.trim(),
        });
        applyStatus(next);
        deps.toast(next && next.configured
          ? 'AI settings saved  (' + next.providerLabel + ' · ' + next.model + ')'
          : 'AI settings saved — add an API key to turn AI on');
      } catch (err) {
        deps.toast(err.message || String(err));
      } finally {
        saveBtn.disabled = false;
      }
    };
    removeBtn.onclick = async function () {
      if (!window.confirm('Remove the saved ' + providers()[provider].label +
       ' API key from this Mac? AI tools will stop working until a key is added again.')) return;
      removeBtn.disabled = true;
      try {
        var next = await callAi('setSettings', {
          provider: provider,
          endpoint: endpointInput.value.trim(),
          model: chosenModel() || providers()[provider].defaultModel,
          clearKey: true,
        });
        applyStatus(next);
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
    openFlashcardLibrary: openFlashcardLibrary,
    listFlashcardSets: listFlashcardSets,
    saveFlashcardSet: saveFlashcardSet,
    deleteFlashcardSet: deleteFlashcardSet,
    listFlashcardFolders: listFlashcardFolders,
    createFlashcardFolder: createFlashcardFolder,
    renameFlashcardFolder: renameFlashcardFolder,
    deleteFlashcardFolder: deleteFlashcardFolder,
    flashcardSetsInFolder: flashcardSetsInFolder,
    parseFlashcardTemplate: parseFlashcardTemplate,
    addManualFlashcardSet: addManualFlashcardSet,
    renderSettingsSection: renderSettingsSection,
    _internals: {
      collectPageText: collectPageText,
      collectNotebookText: collectNotebookText,
      normalizeFlashcardSet: normalizeFlashcardSet,
      parseFlashcardSets: parseFlashcardSets,
      normalizeFlashcardFolder: normalizeFlashcardFolder,
      parseFlashcardFolders: parseFlashcardFolders,
      normalizeFlashcardColor: normalizeFlashcardColor,
      FLASHCARD_STORAGE_KEY: FLASHCARD_STORAGE_KEY,
      FLASHCARD_FOLDER_STORAGE_KEY: FLASHCARD_FOLDER_STORAGE_KEY,
      FLASHCARD_SET_CAP: FLASHCARD_SET_CAP,
      FLASHCARD_FOLDER_SET_CAP: FLASHCARD_FOLDER_SET_CAP,
      FLASHCARD_COLORS: FLASHCARD_COLORS,
    },
  };
})();
