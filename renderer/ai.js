/* CozyInk AI panel (renderer) — Gemini / Claude / OpenAI-compatible.
   Handwriting recognition, summary, Q&A chat and flashcards/quiz for
/* CozyInk AI panel (renderer) — Gemini features.
   Handwriting recognition, summary, Q&A chat, flashcards/quiz and a
   study-path advisor chat for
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
  var scope = 'notebook'; // 'page' | 'notebook' | 'range'
  var rangeFrom = null; // 1-based page range, set when the panel opens
  var rangeTo = null;
  var busy = false;
  var panelCtx = null; // open dialog: selectTool/resultOf/isConfigured
  /* Chat history is partitioned by scope as well as notebook
     (nbId -> scopeKey -> [{role:'user'|'model', text}]): switching
     scope mid-chat must never send the previous scope's Q&A along
     with the new scope's notes — the hint promises "This chat uses
     X only", so history, greeting and note text all stay in scope.
     Switching back to a scope restores its own conversation. */
  var chatByNotebook = {};
  var advisorByNotebook = {};
  var panelScopeControls = []; // scope buttons + range inputs of the open panel

  /* ---------------- bridge ---------------- */
  function bridge() {
    if (!window.macNotes || !window.macNotes.ai) {
      throw new Error('AI needs a newer version of CozyInk (AI bridge missing).');
    }
    return window.macNotes.ai;
  }
  /* main.js wraps IPC errors as {error: message}; unwrap to a throw. */
  async function callAi(method, arg) {
    var res = await bridge()[method](arg);
    if (res && typeof res === 'object' && res.error) throw new Error(res.error);
    return res;
  }
  /* Streaming variant (Ask / Study advisor / Summarize): onChunk
     receives each text delta as the provider generates it, so the
     first words appear immediately instead of after the whole
     answer. The promise still resolves with the full text, which
     is what history/copy use. An older bridge that ignores the
     callback simply never calls it and the final text renders. */
  async function callAiStream(method, arg, onChunk) {
    var res = await bridge()[method](arg, onChunk);
    if (res && typeof res === 'object' && res.error) throw new Error(res.error);
    return res;
  }
  /* Accumulate streamed deltas and re-render at most every 40 ms
     (the first delta renders at once). apply(partialText) paints
     the bubble/body; stop() cancels a pending paint. */
  function makeStreamView(apply) {
    var text = '';
    var lastPaint = 0;
    var timer = null;
    function flush() {
      timer = null;
      lastPaint = Date.now();
      apply(text);
    }
    return {
      push: function (delta) {
        if (!delta) return;
        text += delta;
        var wait = 40 - (Date.now() - lastPaint);
        if (wait <= 0) {
          if (timer) { clearTimeout(timer); timer = null; }
          flush();
        } else if (!timer) {
          timer = setTimeout(flush, wait);
        }
      },
      stop: function () {
        if (timer) { clearTimeout(timer); timer = null; }
      },
    };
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
  /* Clamp the stored 1-based range to the notebook (and un-swap it),
     so a range picked on a longer notebook never reads past the end
     of a shorter one. Returns [from, to] 1-based, inclusive. */
  function normalizedRange(nb) {
    var count = nb && Array.isArray(nb.pages) ? nb.pages.length : 0;
    var from = Math.floor(Number(rangeFrom));
    var to = Math.floor(Number(rangeTo));
    if (!isFinite(from) || from < 1) from = 1;
    if (!isFinite(to) || to < 1) to = count || 1;
    if (count) { from = Math.min(from, count); to = Math.min(to, count); }
    if (to < from) { var tmp = from; from = to; to = tmp; }
    return [from, to];
  }
  function collectRangeText(nb) {
    if (!nb || !Array.isArray(nb.pages)) return '';
    var range = normalizedRange(nb);
    var chunks = [];
    for (var i = range[0] - 1; i <= range[1] - 1 && i < nb.pages.length; i++) {
      var text = collectPageText(nb.pages[i]);
      if (text) chunks.push('## Page ' + (i + 1) + '\n' + text);
    }
    return chunks.join('\n\n');
  }
  /* Every scope-aware tool honours all three scopes exactly:
     Summarize / Flashcards / Mind map, and the Ask / Study advisor
     chats ('This page' chats about the current page only, 'Whole
     notebook' about every page, 'Page range' about From-to).
     Recognize always works on the current page. */
  function collectScopeText(nb, pageIdx) {
    if (scope === 'page') return collectPageText(nb.pages[pageIdx]);
    if (scope === 'range') return collectRangeText(nb);
    return collectNotebookText(nb);
  }
  function collectChatText(nb) {
    if (!nb || !Array.isArray(nb.pages)) return '';
    return collectScopeText(nb, deps.getPageIndex());
  }
  function scopeLabel(nb) {
    if (scope === 'page') return 'this page';
    if (scope === 'range') {
      var range = normalizedRange(nb);
      return range[0] === range[1]
        ? 'page ' + range[0]
        : 'pages ' + range[0] + '\u2013' + range[1];
    }
    return 'the whole notebook';
  }
  /* Chat labels name the same scope collectChatText collects. */
  function chatScopeLabel(nb) {
    return scopeLabel(nb);
  }
  /* Identity of the exact scope a chat is about: the page index for
     This page, the normalized bounds for Page range, the notebook
     itself for Whole notebook. */
  function chatScopeKey(nb) {
    if (scope === 'page') return 'page:' + deps.getPageIndex();
    if (scope === 'range') {
      var range = normalizedRange(nb);
      return 'range:' + range[0] + '-' + range[1];
    }
    return 'notebook';
  }
  function chatHistory(store, nb) {
    var nbId = nb.meta.id;
    if (!store[nbId]) store[nbId] = {};
    var key = chatScopeKey(nb);
    if (!store[nbId][key]) store[nbId][key] = [];
    return store[nbId][key];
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
     derived front/back so older builds still read them. A card the
     owner marked "Know" while studying carries known:true in the
     stored set (absent = still learning), keyed by the card's
     position in the set, so marks survive shuffling and re-opening. */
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
  /* Spaced repetition lives in study-helpers.js (loaded before this
     file in the app); the tiny fallback keeps this module working
     when loaded on its own (QA harness). Schedule per card:
     srs {level, dueAt, intervalDays, lastReviewedAt}; Know advances
     1 -> 3 -> 7 days, Still learning resets and returns in 1 day.
     Old cards migrate in normalizeCards: known = due in 7 days,
     still learning = due now, and listFlashcardSets writes the
     migrated schedule back once so the dates stop moving. */
  function srsDayMs() { return 24 * 60 * 60 * 1000; }
  function normalizeCardSrs(card, now) {
    var helpers = typeof window !== 'undefined' &&
      window.MacNotesStudyHelpers;
    if (helpers && helpers.normalizeSrs) {
      return helpers.normalizeSrs(card && card.srs, card && card.known, now);
    }
    var at = isFinite(Number(now)) ? Number(now) : Date.now();
    var raw = card && card.srs;
    if (raw && isFinite(Number(raw.dueAt)) && Number(raw.dueAt) > 0) {
      return { level: Math.max(0, Math.min(3, Math.floor(Number(raw.level)) || 0)),
        dueAt: Number(raw.dueAt),
        intervalDays: Math.max(0, Math.floor(Number(raw.intervalDays)) || 0),
        lastReviewedAt: Number(raw.lastReviewedAt) > 0
          ? Number(raw.lastReviewedAt) : null };
    }
    return card && card.known === true
      ? { level: 3, dueAt: at + 7 * srsDayMs(), intervalDays: 7, lastReviewedAt: null }
      : { level: 0, dueAt: at, intervalDays: 0, lastReviewedAt: null };
  }
  function scheduleCardSrs(card, known, now) {
    var helpers = typeof window !== 'undefined' &&
      window.MacNotesStudyHelpers;
    if (helpers && helpers.scheduleSrs) {
      return helpers.scheduleSrs(card, known, now);
    }
    var at = isFinite(Number(now)) ? Number(now) : Date.now();
    var current = normalizeCardSrs(card, at);
    if (!known) {
      return { level: 0, dueAt: at + srsDayMs(), intervalDays: 1, lastReviewedAt: at };
    }
    var interval = [1, 3, 7][Math.min(current.level, 2)];
    return { level: Math.min(current.level + 1, 3),
      dueAt: at + interval * srsDayMs(), intervalDays: interval, lastReviewedAt: at };
  }
  function isCardDue(card, now) {
    var at = isFinite(Number(now)) ? Number(now) : Date.now();
    return normalizeCardSrs(card, at).dueAt <= at;
  }
  function flashcardDueCount(set, now) {
    if (!set || !Array.isArray(set.cards)) return 0;
    return set.cards.filter(function (c) { return isCardDue(c, now); }).length;
  }
  function flashcardNextDueAt(set, now) {
    var at = isFinite(Number(now)) ? Number(now) : Date.now();
    var next = null;
    ((set && set.cards) || []).forEach(function (c) {
      var dueAt = normalizeCardSrs(c, at).dueAt;
      if (dueAt > at && (next == null || dueAt < next)) next = dueAt;
    });
    return next;
  }
  function dueLabelFor(card, now) {
    var at = isFinite(Number(now)) ? Number(now) : Date.now();
    var dueAt = normalizeCardSrs(card, at).dueAt;
    if (dueAt <= at) return 'Due now';
    var days = Math.ceil((dueAt - at) / srsDayMs());
    if (days <= 1) return 'Due tomorrow';
    return 'Due in ' + days + ' days';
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
      /* Known/unknown mark from studying; only a literal true is
         kept, anything else reads as still learning. */
      if (c && c.known === true) card.known = true;
      card.srs = normalizeCardSrs(c);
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
    try {
      var raw = store.getItem(FLASHCARD_STORAGE_KEY);
      var sets = parseFlashcardSets(raw);
      /* One-time SRS migration: old stored cards have no srs, so
         normalizeCards just invented due dates relative to now.
         Write them back once or a known card's "+7 days" would
         move forward on every read and never come due. */
      var parsed = null;
      try { parsed = JSON.parse(raw || '[]'); } catch (e) { parsed = null; }
      var needsMigration = Array.isArray(parsed) && parsed.some(function (set) {
        return set && Array.isArray(set.cards) && set.cards.some(function (c) {
          return c && (c.front || c.back || c.word || c.meaning) &&
            !(c.srs && isFinite(Number(c.srs.dueAt)) && Number(c.srs.dueAt) > 0);
        });
      });
      if (needsMigration && sets.length) writeFlashcardSets(sets);
      return sets;
    } catch (e) { return []; }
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
  /* ---------------- known / still-learning marks ----------------
     Marks live on the stored cards themselves (known:true), so
     they ride the existing set save path and every re-read of the
     library sees them. The card is identified by its index within
     the set — the order cards were saved in — never by its place
     in a shuffled/filtered study session. */
  function flashcardKnownCount(set) {
    if (!set || !Array.isArray(set.cards)) return 0;
    return set.cards.filter(function (c) { return c && c.known === true; }).length;
  }
  function updateStoredFlashcardSet(setId, mutate) {
    var sets = listFlashcardSets();
    var found = null;
    sets.forEach(function (s) { if (s.id === setId) found = s; });
    if (!found || !mutate(found)) return null;
    if (!writeFlashcardSets(sets)) return null;
    notifyFlashcardSetsChanged(sets.length);
    return found;
  }
  function setFlashcardCardKnown(setId, cardIndex, known, now) {
    var index = Math.floor(Number(cardIndex));
    return updateStoredFlashcardSet(setId, function (set) {
      if (!isFinite(index) || index < 0 || index >= set.cards.length) return false;
      set.cards[index].srs = scheduleCardSrs(set.cards[index], !!known, now);
      if (known) set.cards[index].known = true;
      else delete set.cards[index].known;
      return true;
    });
  }
  function resetFlashcardKnown(setId, now) {
    var at = isFinite(Number(now)) ? Number(now) : Date.now();
    return updateStoredFlashcardSet(setId, function (set) {
      set.cards.forEach(function (c) {
        delete c.known;
        c.srs = { level: 0, dueAt: at, intervalDays: 0, lastReviewedAt: null };
      });
      return true;
    });
  }

  /* ---------------- editing cards in a saved set ----------------
     Add / edit / delete one card at a time; every change writes
     straight back to storage (no separate save step), so counts
     and known progress re-read correctly everywhere. Only the
     touched card changes: the set's title, colour, folder, quiz
     and every other card — including its Know / Still learning
     mark — are left exactly as stored, and an edited card keeps
     its own mark too. A newly added card starts still learning.

     Fields stay in the shape already stored. A vocabulary card
     (word / pronunciation / meaning / example) edits those four
     fields and its front/back are re-derived (word + pronunciation,
     meaning + example) so they can never go stale. A plain card
     edits front / back; giving it a pronunciation or an example
     turns it into a vocabulary card (front becomes the word, back
     the meaning) so the new fields actually show while studying.
     New cards in a manual / vocabulary set are vocabulary cards;
     in a plain (AI) set they stay plain unless a pronunciation or
     example is typed. Returns {set} or {error} like
     addManualFlashcardSet, so the UI can show the reason as-is. */
  function isVocabFlashcard(card) {
    return !!(card && (card.word || card.pronunciation ||
      card.meaning || card.example));
  }
  /* The four editable fields of a stored card, ready for a form:
     front is the word on a vocabulary card, back its meaning. */
  function flashcardCardFields(card) {
    card = card || {};
    var vocab = isVocabFlashcard(card);
    var front = vocab ? (card.word || card.front || '') : (card.front || '');
    var back = vocab ? (card.meaning || card.back || '') : (card.back || '');
    /* A vocabulary card with no word/meaning of its own derived its
       front/back from the pronunciation/example alone — do not
       offer that text back as the word/meaning as well. */
    if (vocab && !card.word && front === card.pronunciation) front = '';
    if (vocab && !card.meaning && back === card.example) back = '';
    return {
      front: front, back: back,
      pronunciation: card.pronunciation || '',
      example: card.example || '',
      vocab: vocab,
    };
  }
  function buildFlashcardCard(fields, existing, forceVocab) {
    fields = fields || {};
    var pronunciation = cleanText(fields.pronunciation, 500);
    var example = cleanText(fields.example);
    var vocab = !!forceVocab || isVocabFlashcard(existing) ||
      !!pronunciation || !!example;
    var front = cleanText(
      fields.front != null ? fields.front : fields.word, vocab ? 500 : 2000);
    var back = cleanText(
      fields.back != null ? fields.back : fields.meaning);
    if (!front) {
      return { error: 'The front of the card is empty — type the ' +
        (vocab ? 'word' : 'question') + ' first.' };
    }
    if (!back) {
      return { error: 'The back of the card is empty — type the ' +
        (vocab ? 'meaning' : 'answer') + ' first.' };
    }
    var card = vocab ? {
      word: front,
      pronunciation: pronunciation,
      meaning: back,
      example: example,
      front: pronunciation ? front + '\n' + pronunciation : front,
      back: example ? back + '\n' + example : back,
    } : { front: front, back: back };
    if (existing && existing.known === true) card.known = true;
    card.srs = existing ? normalizeCardSrs(existing)
      : { level: 0, dueAt: Date.now(), intervalDays: 0, lastReviewedAt: null };
    return { card: card };
  }
  function storedFlashcardSet(setId) {
    var found = null;
    listFlashcardSets().forEach(function (s) {
      if (s.id === setId) found = s;
    });
    return found;
  }
  function addFlashcardCard(setId, fields) {
    var set = storedFlashcardSet(setId);
    if (!set) return { error: 'That set no longer exists — go back and pick it again.' };
    if (set.cards.length >= FLASHCARD_CARD_CAP) {
      return { error: 'This set already holds ' + FLASHCARD_CARD_CAP +
        ' cards — split the rest into another set.' };
    }
    var vocab = set.source === 'manual' || set.cards.some(isVocabFlashcard);
    var built = buildFlashcardCard(fields, null, vocab);
    if (!built.card) return built;
    var updated = updateStoredFlashcardSet(setId, function (stored) {
      stored.cards.push(built.card);
      return true;
    });
    if (!updated) return { error: 'Could not save the card on this computer — storage may be full.' };
    return { set: updated, index: updated.cards.length - 1 };
  }
  function updateFlashcardCard(setId, cardIndex, fields) {
    var set = storedFlashcardSet(setId);
    if (!set) return { error: 'That set no longer exists — go back and pick it again.' };
    var index = Math.floor(Number(cardIndex));
    if (!isFinite(index) || index < 0 || index >= set.cards.length) {
      return { error: 'That card no longer exists — the list has been refreshed.' };
    }
    var built = buildFlashcardCard(fields, set.cards[index], false);
    if (!built.card) return built;
    var updated = updateStoredFlashcardSet(setId, function (stored) {
      if (index >= stored.cards.length) return false;
      stored.cards[index] = built.card;
      return true;
    });
    if (!updated) return { error: 'Could not save the card on this computer — storage may be full.' };
    return { set: updated, index: index };
  }
  function deleteFlashcardCard(setId, cardIndex) {
    var set = storedFlashcardSet(setId);
    if (!set) return { error: 'That set no longer exists — go back and pick it again.' };
    var index = Math.floor(Number(cardIndex));
    if (!isFinite(index) || index < 0 || index >= set.cards.length) {
      return { error: 'That card no longer exists — the list has been refreshed.' };
    }
    /* An empty set would vanish from the library on the next read,
       so the last card stays — deleting the whole set is the way
       to remove it. */
    if (set.cards.length <= 1) {
      return { error: 'A set needs at least one card — delete the whole set instead.' };
    }
    var updated = updateStoredFlashcardSet(setId, function (stored) {
      if (stored.cards.length <= 1 || index >= stored.cards.length) return false;
      stored.cards.splice(index, 1);
      return true;
    });
    if (!updated) return { error: 'Could not delete the card on this computer — storage may be full.' };
    return { set: updated, index: index };
  }
  /* ---------------- pronunciation (speech) + export ----------------
     Issue 3 (1.7): a speaker button speaks the card's term with the
     built-in speechSynthesis — no network, no key. The language is
     guessed from the term itself (English vocabulary is the common
     case; Vietnamese / CJK / other scripts pick their own voice),
     any previous utterance is stopped first, and a computer with
     no speech support simply reports false so the UI can say so.
     Issue 4 (1.7): a set exports as Quizlet-importable text
     (term<TAB>definition, one card per line) or Anki-importable
     TSV (Front/Back, quoted when a field holds a tab, quote or
     newline). Pronunciation and example ride along on the
     definition side so the term stays clean for Quizlet/Anki
     text-to-speech. The builders are pure so tests can pin the
     exact bytes. */
  function flashcardTermText(card) {
    if (!card) return '';
    var fields = flashcardCardFields(card);
    return String(fields.front || '').trim();
  }
  function flashcardSpeechText(card) {
    return flashcardTermText(card)
      .replace(/[*_`#]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }
  function detectSpeechLang(text) {
    var t = String(text || '');
    if (/[\u3040-\u30FF]/.test(t)) return 'ja-JP'; // kana
    if (/[\uAC00-\uD7AF]/.test(t)) return 'ko-KR'; // hangul
    if (/[\u4E00-\u9FFF]/.test(t)) return 'zh-CN'; // han
    if (/[\u0400-\u04FF]/.test(t)) return 'ru-RU'; // cyrillic
    if (/[\u0600-\u06FF]/.test(t)) return 'ar-SA'; // arabic
    if (/[\u0590-\u05FF]/.test(t)) return 'he-IL'; // hebrew
    if (/[\u0E00-\u0E7F]/.test(t)) return 'th-TH'; // thai
    if (/[\u0900-\u097F]/.test(t)) return 'hi-IN'; // devanagari
    /* Vietnamese: the stacked-diacritic letters and đ/ơ/ư/ă do not
       occur in English/French/German vocabulary. */
    if (/[\u0102\u0103\u0110\u0111\u01A0\u01A1\u01AF\u01B0\u1EA0-\u1EF9]/.test(t)) {
      return 'vi-VN';
    }
    return 'en-US';
  }
  function pickSpeechVoice(voices, lang) {
    if (!Array.isArray(voices) || !voices.length) return null;
    var want = String(lang || '').toLowerCase().replace(/_/g, '-');
    var base = want.split('-')[0];
    var best = null;
    var bestScore = -1;
    voices.forEach(function (v) {
      if (!v) return;
      var vlang = String(v.lang || '').toLowerCase().replace(/_/g, '-');
      var score = -1;
      if (vlang === want) score = 4;
      else if (vlang.split('-')[0] === base) score = 3;
      else if (v.default) score = 1;
      else return;
      if (v.default) score += 0.5;
      if (v.localService) score += 0.25;
      if (score > bestScore) { bestScore = score; best = v; }
    });
    return best;
  }
  /* Speak a card's term. opts may inject {synth, Utterance} (tests);
     by default the window's speechSynthesis is used. Returns true
     when speech started, false when unavailable / nothing to say. */
  function speakFlashcardTerm(card, opts) {
    opts = opts || {};
    var text = typeof card === 'string'
      ? card.replace(/[*_`#]+/g, ' ').replace(/\s+/g, ' ').trim()
      : flashcardSpeechText(card);
    if (!text) return false;
    var synth = opts.synth ||
      (typeof window !== 'undefined' ? window.speechSynthesis : null);
    var Utterance = opts.Utterance ||
      (typeof window !== 'undefined' ? window.SpeechSynthesisUtterance : null);
    if (!synth || typeof synth.speak !== 'function' || !Utterance) return false;
    try {
      if (typeof synth.cancel === 'function') synth.cancel(); // stop previous
      var utter = new Utterance(text);
      utter.lang = detectSpeechLang(text);
      utter.rate = 0.95;
      var voices = [];
      try {
        voices = typeof synth.getVoices === 'function' ? synth.getVoices() : [];
      } catch (e) { voices = []; }
      var voice = pickSpeechVoice(voices, utter.lang);
      if (voice) utter.voice = voice;
      synth.speak(utter);
      return true;
    } catch (e) { return false; }
  }
  function flashcardExportFields(card) {
    var fields = flashcardCardFields(card || {});
    return {
      term: String(fields.front || '').trim(),
      definition: String(fields.back || '').trim(),
      pronunciation: String(fields.pronunciation || '').trim(),
      example: String(fields.example || '').trim(),
    };
  }
  function flashcardExportRows(cards) {
    return (Array.isArray(cards) ? cards : [])
      .map(flashcardExportFields)
      .filter(function (r) {
        return r.term || r.definition || r.pronunciation || r.example;
      });
  }
  function flattenExportField(v) {
    return String(v || '').replace(/[\t\r\n]+/g, ' ')
      .replace(/ {2,}/g, ' ').trim();
  }
  function ankiExportField(v) {
    var text = String(v || '');
    if (/[\t\r\n"]/.test(text)) {
      return '"' + text.replace(/"/g, '""') + '"';
    }
    return text;
  }
  /* format: 'quizlet' | 'anki'. Accepts a set ({cards}) or cards. */
  function buildFlashcardExport(setOrCards, format) {
    var cards = Array.isArray(setOrCards)
      ? setOrCards : (setOrCards && setOrCards.cards) || [];
    var rows = flashcardExportRows(cards);
    if (format === 'anki') {
      var lines = ['#separator:tab', '#html:false'];
      rows.forEach(function (r) {
        var back = [r.pronunciation, r.definition,
          r.example ? 'Example: ' + r.example : '']
          .filter(Boolean).join('\n');
        lines.push(ankiExportField(r.term) + '\t' + ankiExportField(back));
      });
      return lines.join('\n') + '\n';
    }
    /* Quizlet: term<TAB>definition, one card per line — tabs and
       newlines inside a field flatten to spaces so the row count
       Quizlet sees is the card count. */
    return rows.map(function (r) {
      var head = [r.pronunciation, r.definition].filter(Boolean).join(' ');
      var definition = head +
        (r.example ? (head ? ' \u2014 ' : '') + 'Example: ' + r.example : '');
      return flattenExportField(r.term) + '\t' + flattenExportField(definition);
    }).join('\n') + (rows.length ? '\n' : '');
  }
  function flashcardExportFilename(title, format) {
    var slug = String(title || '')
      .replace(/[\\\/:*?"<>|#%{}^~\[\]`;@&=+$,]+/g, '-')
      .replace(/\s+/g, '-')
      .replace(/-{2,}/g, '-')
      .replace(/^[.-]+|[.-]+$/g, '')
      .slice(0, 80)
      .replace(/[.-]+$/, '');
    if (!slug) slug = 'flashcards';
    return slug + (format === 'anki' ? '-anki.tsv' : '-quizlet.txt');
  }
  /* Same download shape as the mind-map PNG export: an <a download>
     click, Blob URL when available, data URI otherwise. */
  function downloadTextFile(name, text) {
    var a = document.createElement('a');
    a.download = name;
    var url = null;
    try {
      url = URL.createObjectURL(
        new Blob([text], { type: 'text/plain;charset=utf-8' }));
      a.href = url;
    } catch (e) {
      a.href = 'data:text/plain;charset=utf-8,' + encodeURIComponent(text);
    }
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (url) setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
  }
  function downloadFlashcardExport(set, format) {
    var cards = (set && set.cards) || [];
    var count = flashcardExportRows(cards).length;
    if (!count) return null;
    var name = flashcardExportFilename(set && set.title, format);
    downloadTextFile(name, buildFlashcardExport(set, format));
    return { filename: name, count: count, format: format };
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
    clearFlashcardDraft(id);
    return { deleted: true, moved: moved };
  }

  /* ---------------- manual set input ----------------
     Hand-typed cards, auto-detected per card; formats may be mixed
     in one paste:
       1. one line:  word : meaning     (a single colon; "::" also works)
       2. one line:  word - meaning     (spaced hyphen, so hyphenated
                                         words like "well-known" survive)
       3. one line:  word<TAB>meaning
       4. 3-line block: word / meaning / example
       5. 4-line block: word / pronunciation / meaning / example
     One-line cards may sit on consecutive lines. Block cards (3/4
     lines) are separated from their neighbours by a blank line, so
     an example sentence containing " : " or " - " is never mistaken
     for a one-line card: a 3/4-line block is only read as one-line
     cards when EVERY line in it has a word/meaning separator.
     In a 3-line block whose 2nd line looks like a pronunciation
     (/.../, [...] or IPA), it is read as word / pronunciation /
     meaning with no example. Front = word + pronunciation, back =
     meaning + example; absent fields stay empty.
     Returns {cards, errors, warnings, ok}; every error/warning
     names the 1-based line it is about so the owner can fix the
     exact line. Unreadable lines are left out of `cards` (and block
     saving) instead of being guessed at. */
  var FLASHCARD_FORMAT_HINT =
    'Use "word : meaning", "word - meaning", a Tab between word and ' +
    'meaning, or a block of 3 lines (word / meaning / example) or ' +
    '4 lines (word / pronunciation / meaning / example) with a blank ' +
    'line between block cards.';
  function isPronunciationLine(text) {
    var t = String(text || '').trim();
    if (/^\/[^/]+\/?$/.test(t) || /^\[[^\]]+\]$/.test(t)) return true;
    /* Bare IPA (no slashes): IPA-only letters/stress marks and no
       spaces, e.g. "ˈæp.əl". Plain respellings stay meaning lines. */
    return !/\s/.test(t) && /[əɪʊæʌɑɔɛðθʃʒŋˈˌː]/.test(t);
  }
  /* Split one "word <sep> meaning" line. The earliest separator in
     the line wins, so "laptop : a computer - portable" splits at
     the colon and "well-known - famous: ..." at the hyphen.
     Returns {word, meaning} or null when no separator is present,
     or {error} when a separator is there but a side is empty. */
  function splitFlashcardLine(text) {
    var candidates = [];
    var tab = text.indexOf('\t');
    if (tab >= 0) candidates.push({ at: tab, len: 1 });
    var colon = text.search(/::|:/);
    if (colon >= 0) {
      candidates.push({ at: colon, len: text.substr(colon, 2) === '::' ? 2 : 1 });
    }
    var dash = text.search(/\s[-\u2013\u2014]\s/);
    if (dash >= 0) candidates.push({ at: dash + 1, len: 1 });
    if (!candidates.length) return null;
    candidates.sort(function (a, b) { return a.at - b.at; });
    var sep = candidates[0];
    var word = text.slice(0, sep.at).trim();
    var meaning = text.slice(sep.at + sep.len).trim();
    if (!word || !meaning) {
      return { error: 'both sides are needed — write the word, the ' +
        'separator, then the meaning, e.g. "laptop : portable computer".' };
    }
    return { word: word, meaning: meaning };
  }
  function parseFlashcardTemplate(text) {
    var errors = [];
    var warnings = [];
    var entries = []; // {card, line} in input order
    var blocks = [];
    var block = [];
    String(text == null ? '' : text).replace(/\r\n?/g, '\n')
      .split('\n').forEach(function (raw, i) {
        if (!raw.trim()) {
          if (block.length) { blocks.push(block); block = []; }
          return;
        }
        /* Keep inner tabs (tab-separated cards); trim the edges. */
        block.push({ line: i + 1, text: raw.trim() });
      });
    if (block.length) blocks.push(block);
    if (!blocks.length) {
      errors.push({ line: 1, message: 'No cards yet — type at least one card. ' +
        FLASHCARD_FORMAT_HINT });
      return { cards: [], errors: errors, warnings: warnings, ok: false };
    }
    function pushCard(line, word, pronunciation, meaning, example) {
      entries.push({ line: line, card: {
        word: word,
        pronunciation: pronunciation || '',
        meaning: meaning,
        example: example || '',
        front: pronunciation ? word + '\n' + pronunciation : word,
        back: example ? meaning + '\n' + example : meaning,
      } });
    }
    blocks.forEach(function (lines) {
      var splits = lines.map(function (l) { return splitFlashcardLine(l.text); });
      var splitsOk = splits.map(function (sp) { return !!(sp && !sp.error); });
      /* One-line cards on consecutive lines vs one block card:
         every line splitting means one-line cards; so does the
         first line splitting (a block card's word line never holds
         a separator, but a broken one-line card among good ones
         must error, not be swallowed as a block). A 4-line block
         whose last three lines split and whose 2nd line is not a
         pronunciation is also one-line cards with a broken first
         line. Otherwise 3/4 lines are one block card, however many
         separators its meaning and example lines contain — a word
         line with no separator plus two following lines is always
         the 3-line format, even when the meaning and example both
         hold separators and the example has no final punctuation.
         (The mirror ambiguity — a broken first one-liner followed
         by two good ones — is by that same rule a valid 3-line
         block; the preview shows exactly how it was read.) */
      var oneLineMode = splitsOk.every(Boolean) || splitsOk[0] ||
        (lines.length === 4 && splitsOk[1] && splitsOk[2] && splitsOk[3] &&
          !isPronunciationLine(lines[1].text));
      if ((lines.length === 3 || lines.length === 4) && !oneLineMode) {
        /* A block card. */
        if (lines.length === 4) {
          if (!isPronunciationLine(lines[1].text) && splitsOk[3] &&
              !splitsOk[1] && !splitsOk[2]) {
            warnings.push({ line: lines[3].line,
              message: 'Line ' + lines[3].line + ' was read as the example ' +
                'of the card above. If it is its own one-line card, put a ' +
                'blank line before it.' });
          }
          pushCard(lines[0].line, lines[0].text, lines[1].text,
            lines[2].text, lines[3].text);
        } else if (isPronunciationLine(lines[1].text)) {
          pushCard(lines[0].line, lines[0].text, lines[1].text, lines[2].text, '');
        } else {
          pushCard(lines[0].line, lines[0].text, '', lines[1].text, lines[2].text);
        }
        return;
      }
      if (lines.length > 1 && !splitsOk.some(Boolean)) {
        errors.push({ line: lines[0].line,
          endLine: lines[lines.length - 1].line,
          message: 'Lines ' + lines[0].line + '–' +
            lines[lines.length - 1].line +
            ' could not be read as cards. ' + FLASHCARD_FORMAT_HINT });
        return;
      }
      lines.forEach(function (l, i) {
        var sp = splits[i];
        if (sp && !sp.error) { pushCard(l.line, sp.word, '', sp.meaning, ''); return; }
        errors.push({ line: l.line, endLine: l.line,
          message: sp && sp.error
            ? 'Line ' + l.line + ': ' + sp.error
            : 'Line ' + l.line + ' could not be read as a card. ' +
              FLASHCARD_FORMAT_HINT });
      });
    });
    if (entries.length > FLASHCARD_CARD_CAP) {
      errors.push({ line: entries[FLASHCARD_CARD_CAP].line,
        message: 'Too many cards — a set holds at most ' + FLASHCARD_CARD_CAP +
          ' cards. Split the rest into another set.' });
      entries = entries.slice(0, FLASHCARD_CARD_CAP);
    }
    var seenWords = {};
    entries.forEach(function (entry, idx) {
      var key = entry.card.word.toLowerCase();
      if (seenWords[key]) {
        warnings.push({ line: entry.line, card: idx + 1,
          message: 'Card ' + (idx + 1) + ' (line ' + entry.line + '): “' +
            entry.card.word + '” already appears on line ' + seenWords[key] + '.' });
      } else {
        seenWords[key] = entry.line;
      }
    });
    var cards = entries.map(function (entry) { return entry.card; });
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
    if (!cleanText(input.title, 200)) {
      return { error: 'Give the set a title first.' };
    }
    var parsed = parseFlashcardTemplate(input.text);
    if (!parsed.ok) {
      return { error: 'Fix the highlighted lines first, then save.', errors: parsed.errors };
    }
    var set = saveFlashcardSet({
      title: cleanText(input.title, 200),
      scope: 'manual', source: 'manual',
      folderId: folderId,
      color: input.color,
      cards: parsed.cards, quiz: [],
    });
    if (!set) return { error: 'Could not save the set on this computer — storage may be full.' };
    return { set: set, warnings: parsed.warnings };
  }

  /* ---------------- new-set drafts ----------------
     A half-typed manual set is kept per folder in localStorage, so
     Cancel, the modal X, or closing the app never loses typed
     cards. Reopening "+ New set" in that folder restores it; a
     successful save (or clearing title + cards) removes it. */
  var FLASHCARD_DRAFT_KEY_PREFIX = 'macnotes-flashcard-draft-';
  function loadFlashcardDraft(folderId) {
    var store = flashcardStorage();
    if (!store || !folderId) return null;
    var raw;
    try { raw = JSON.parse(store.getItem(FLASHCARD_DRAFT_KEY_PREFIX + folderId) || 'null'); }
    catch (e) { return null; }
    if (!raw || typeof raw !== 'object') return null;
    var draft = {
      title: cleanText(raw.title, 200),
      text: String(raw.text == null ? '' : raw.text).slice(0, 60000),
      color: normalizeFlashcardColor(raw.color, raw.title),
    };
    return (draft.title || draft.text.trim()) ? draft : null;
  }
  function saveFlashcardDraft(folderId, draft) {
    var store = flashcardStorage();
    if (!store || !folderId) return false;
    draft = draft || {};
    var title = cleanText(draft.title, 200);
    var text = String(draft.text == null ? '' : draft.text).slice(0, 60000);
    if (!title && !text.trim()) return clearFlashcardDraft(folderId);
    try {
      store.setItem(FLASHCARD_DRAFT_KEY_PREFIX + folderId, JSON.stringify({
        title: title, text: text,
        color: normalizeFlashcardColor(draft.color, title),
        updatedAt: Date.now(),
      }));
      return true;
    } catch (e) { return false; }
  }
  function clearFlashcardDraft(folderId) {
    var store = flashcardStorage();
    if (!store || !folderId) return false;
    try { store.removeItem(FLASHCARD_DRAFT_KEY_PREFIX + folderId); return true; }
    catch (e) { return false; }
  }

  /* ---------------- small helpers ---------------- */
  function el(tag, cls, text) { return deps.el(tag, cls, text); }
  function notebook() { return deps.getNotebook(); }
  function notebookTitle(nb) { return (nb && nb.meta && nb.meta.title) || 'Notebook'; }

  /* Speaker button for one card (Issue 3). A real <button> placed
     BESIDE the flip card / list row (never nested inside another
     button), and its click never flips or jumps the study card. */
  function flashcardSpeakerButton(card, cls) {
    var term = flashcardSpeechText(card);
    var btn = el('button', 'study-speak-btn' + (cls ? ' ' + cls : ''));
    btn.type = 'button';
    btn.title = 'Listen to pronunciation' + (term ? ': ' + term : '');
    btn.setAttribute('aria-label', btn.title);
    if (typeof window !== 'undefined' && typeof window.MNIcon === 'function') {
      btn.innerHTML = window.MNIcon('volume');
    } else {
      btn.classList.add('study-speak-text');
      btn.textContent = 'Listen';
    }
    btn.onclick = function (e) {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      if (!speakFlashcardTerm(card) && deps && deps.toast) {
        deps.toast('Pronunciation is not available on this computer');
      }
    };
    return btn;
  }

  /* Export chooser for one set (Issue 4): the owner picks Quizlet
     or Anki, the file downloads straight away. Layered over the
     Flashcard sets page with {stack:true} like the mock-exam save. */
  function showFlashcardExport(set) {
    var count = flashcardExportRows((set && set.cards) || []).length;
    if (!count) {
      if (deps && deps.toast) deps.toast('This set has no cards to export');
      return;
    }
    var modal = deps.openModal('Export flashcards',
      '“' + set.title + '” · ' + count +
      (count === 1 ? ' card' : ' cards') + ' — pick where it is going.',
      false, { stack: true });
    var list = el('div', 'study-export-list');
    [
      { format: 'quizlet', label: 'Quizlet (.txt)',
        hint: 'Term, tab, definition — one card per line. In Quizlet: ' +
          'Create set → Import → paste or upload, tab between term ' +
          'and definition, new line between cards.' },
      { format: 'anki', label: 'Anki (.tsv)',
        hint: 'Front and Back fields for Anki: File → Import, fields ' +
          'separated by tab. Line breaks inside a card are kept.' },
    ].forEach(function (opt) {
      var btn = el('button', 'choice study-export-choice');
      btn.type = 'button';
      btn.appendChild(el('b', null, opt.label));
      btn.appendChild(el('small', 'muted', opt.hint));
      btn.onclick = function () {
        var out = downloadFlashcardExport(set, opt.format);
        deps.closeModal();
        if (out && deps.toast) {
          deps.toast('Exported ' + out.count +
            (out.count === 1 ? ' card' : ' cards') + ' for ' +
            (opt.format === 'anki' ? 'Anki' : 'Quizlet') +
            ' (' + out.filename + ')');
        }
      };
      list.appendChild(btn);
    });
    modal.body.appendChild(list);
    modal.body.appendChild(el('p', 'muted small',
      'Pronunciation and example are included on the definition ' +
      'side, so the term stays clean.'));
    var cancel = el('button', 'pill-btn', 'Cancel');
    cancel.type = 'button';
    cancel.onclick = function () { deps.closeModal(); };
    if (modal.actions) modal.actions.appendChild(cancel);
  }
  function flashcardExportButton(set, cls) {
    var btn = el('button', 'pill-btn' + (cls ? ' ' + cls : ''), 'Export');
    btn.type = 'button';
    btn.title = 'Export this set for Quizlet or Anki';
    btn.disabled = !flashcardExportRows((set && set.cards) || []).length;
    btn.onclick = function () { showFlashcardExport(set); };
    return btn;
  }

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
    /* Scope controls too: switching scope mid-stream would rebuild
       the chat under the streaming bubble. They unlock with the rest. */
    panelScopeControls.forEach(function (b) { b.disabled = on; });
  }

  /* No text in the picked scope yet: explain in the bottom area
     (the picked tool stays selected — bouncing the owner back to a
     "recognize first" prompt in place of every other tool is what
     made the old dialog feel stuck on Recognize). The button
     switches to Recognize, runs it there, and offers a Continue
     back to the original tool. */
  function showNoText(result, actionBtns, retry, fromTool) {
    result.innerHTML = '';
    var box = el('div', 'ai-empty');
    box.appendChild(el('p', null,
     'There is no text to work with yet in ' + scopeLabel(notebook()) +
     ' — it is handwriting so far. Recognize the current page first, then I can use it.'));
    var btn = el('button', 'pill-btn solid', 'Recognize this page first');
    btn.onclick = async function () {
      if (!panelCtx) return;
      panelCtx.selectTool('recognize');
      var text = await runRecognize(panelCtx.resultOf('recognize'), actionBtns);
      if (text && retry) {
        var cont = el('button', 'pill-btn solid', 'Continue \u2192');
        cont.onclick = function () {
          if (fromTool) panelCtx.selectTool(fromTool);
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
    var label = scopeLabel(nb);
    setBusy(true, actionBtns);
    showLoading(result, 'Summarizing ' + label + '\u2026');
    var streamBody = null;
    var streamView = makeStreamView(function (partial) {
      if (!streamBody) {
        result.innerHTML = '';
        result.appendChild(el('h4', 'ai-heading', 'Summary \u2014 ' + label));
        streamBody = el('div', 'ai-rich ai-streaming');
        result.appendChild(streamBody);
      }
      renderRichText(streamBody, partial);
    });
    try {
      var out = await callAiStream('summarize',
        { scope: scope, title: notebookTitle(nb), text: text }, streamView.push);
      streamView.stop();
      result.innerHTML = '';
      result.appendChild(el('h4', 'ai-heading', 'Summary \u2014 ' + label));
      var body = el('div', 'ai-rich');
      renderRichText(body, out.text);
      result.appendChild(body);
      var row = el('div', 'row-gap ai-actions');
      var copyBtn = el('button', 'pill-btn', ' Copy summary');
      copyBtn.onclick = function () { copyText(out.text, 'Summary'); };
      row.appendChild(copyBtn);
      result.appendChild(row);
    } catch (err) {
      streamView.stop();
      showError(result, err, function () { runSummarize(result, actionBtns); });
    } finally {
      setBusy(false, actionBtns);
    }
  }

  /* The panel owns ONE chat input + Send button under the bottom
     area (see openPanel); Ask and Study advisor register their send
     handler for it. Without panel chrome (standalone call) the chat
     builds its own input row inside the result instead. */
  function chatChrome(result, toolId, chat, placeholder) {
    if (chat && chat.input && chat.sendBtn) {
      return { input: chat.input, sendBtn: chat.sendBtn,
        register: function (send) { chat.register(toolId, send); } };
    }
    var formRow = el('div', 'ai-chat-form');
    var input = el('input', 'ai-chat-input');
    input.type = 'text';
    input.placeholder = placeholder;
    var sendBtn = el('button', 'pill-btn solid', 'Send');
    formRow.append(input, sendBtn);
    result.appendChild(formRow);
    return { input: input, sendBtn: sendBtn,
      register: function (send) {
        sendBtn.onclick = function () { send(); };
        input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') send();
        });
      } };
  }

  /* ---------------- b2. Q&A chat ----------------
     Multi-turn chat about exactly the picked scope (this page /
     whole notebook / page range). Returns true when the chat is up
     (false = no text in that scope yet, the recognize-first prompt
     is showing instead). */
  function runChat(result, actionBtns, chat) {
    var nb = notebook(); if (!nb) return false;
    deps.syncCurrentPage();
    if (!collectChatText(nb)) {
      showNoText(result, actionBtns,
        function () { runChat(result, actionBtns, chat); }, 'ask');
      return false;
    }
    var history = chatHistory(chatByNotebook, nb);

    result.innerHTML = '';
    var log = el('div', 'ai-chat-log');
    result.appendChild(log);
    var chrome = chatChrome(result, 'ask', chat,
      'Ask about ' + chatScopeLabel(nb) + '\u2026');
    var input = chrome.input;
    var sendBtn = chrome.sendBtn;

    function bubble(role, text) {
      var b = el('div', 'ai-bubble ' + role);
      if (role === 'model') renderRichText(b, text);
      else b.textContent = text;
      log.appendChild(b);
      log.scrollTop = log.scrollHeight;
      return b;
    }
    if (!history.length) {
      bubble('model', 'Hi! Ask me anything about ' + chatScopeLabel(nb) +
        ' \u2014 definitions, explanations, or a quick recap before your exam.');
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
      var streamBubble = null;
      var streamView = makeStreamView(function (partial) {
        if (!streamBubble) {
          thinking.remove();
          streamBubble = el('div', 'ai-bubble model ai-streaming');
          log.appendChild(streamBubble);
        }
        renderRichText(streamBubble, partial);
        log.scrollTop = log.scrollHeight;
      });
      try {
        deps.syncCurrentPage();
        var out = await callAiStream('chat', {
          title: notebookTitle(nb),
          text: collectChatText(nb),
          history: history.slice(-10),
          question: q,
        }, streamView.push);
        streamView.stop();
        thinking.remove();
        if (streamBubble) streamBubble.remove();
        history.push({ role: 'user', text: q }, { role: 'model', text: out.text });
        if (history.length > 40) history.splice(0, history.length - 40);
        bubble('model', out.text);
      } catch (err) {
        streamView.stop();
        thinking.remove();
        if (streamBubble) streamBubble.remove();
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
    chrome.register(send);
    return true;
  }

  /* ---------------- c. flashcards + quiz ---------------- */
  async function runFlashcards(result, actionBtns) {
    var nb = notebook(); if (!nb) return;
    deps.syncCurrentPage();
    var text = collectScopeText(nb, deps.getPageIndex());
    if (!text) { showNoText(result, actionBtns, function () { runFlashcards(result, actionBtns); }, 'flashcards'); return; }
    setBusy(true, actionBtns);
    showLoading(result, 'Making flashcards from ' + scopeLabel(nb) + '\u2026');
    try {
      var out = await callAi('flashcards', { scope: scope, title: notebookTitle(nb), text: text });
      var saved = saveFlashcardSet({
        title: notebookTitle(nb), scope: scope,
        cards: out.cards || [], quiz: out.quiz || [],
      });
      /* Study the stored copy when there is one, so card indexes
         line up with the saved set and Know marks persist to it. */
      renderStudy(result,
        saved ? saved.cards.slice() : (out.cards || []),
        saved ? saved.quiz.slice() : (out.quiz || []),
        { saved: !!saved, setId: saved ? saved.id : null });
    } catch (err) {
      showError(result, err, function () { runFlashcards(result, actionBtns); });
    } finally {
      setBusy(false, actionBtns);
    }
  }

  function renderStudy(result, cards, quiz, opts) {
    opts = opts || {};
    /* Full-page mode (Flashcard sets library, 1.6): the study stage
       becomes a two-column page — large card + controls on the left,
       the card list in its own scrolling column on the right. The
       AI-panel study (no fullPage) keeps the stacked layout. */
    var fullPage = !!opts.fullPage;
    if (fullPage) result.classList.add('study-page-result');
    var mode = cards.length ? 'cards' : 'quiz';
    var cardIdx = 0, flipped = false;
    var quizIdx = 0, score = 0, answered = false;
    /* Known/unknown study state. `order` holds indexes into the
       set's saved card order (the stable identity marks persist
       by); shuffling and the unknown-only filter only change which
       of those indexes are shown, never the cards themselves. */
    var order = cards.map(function (_, i) { return i; });
    var unknownOnly = !!(opts.unknownOnly && cards.length);
    var dueOnly = !!(opts.dueOnly && cards.length);
    if (dueOnly) unknownOnly = false;
    function knownCount() {
      return cards.filter(function (c) { return c && c.known === true; }).length;
    }
    function dueCount() {
      return cards.filter(function (c) { return isCardDue(c); }).length;
    }
    function visibleOrder() {
      if (dueOnly) {
        return order.filter(function (i) { return isCardDue(cards[i]); });
      }
      return unknownOnly
        ? order.filter(function (i) { return !(cards[i] && cards[i].known === true); })
        : order.slice();
    }
    function firstLine(v) { return String(v || '').split('\n')[0].trim(); }

    result.innerHTML = '';
    if (opts.saved) {
      result.appendChild(el('p', 'muted small ai-saved-note',
       'Saved to Flashcard sets (Loose sets) — find it on the book stack on your desk. '));
    }
    var tabs = el('div', 'row-gap ai-actions' +
      (fullPage ? ' study-page-tabs' : ''));
    var cardsTab = el('button', 'choice', ' Flashcards (' + cards.length + ')');
    var quizTab = el('button', 'choice', ' Quiz (' + quiz.length + ')');
    cardsTab.disabled = !cards.length;
    quizTab.disabled = !quiz.length;
    tabs.append(cardsTab, quizTab);
    if (cards.length && window.MacNotesStudy) {
 var saveDeck = el('button','pill-btn solid study-save-deck','Save deck for review');
      saveDeck.title = 'Save these cards to this notebook’s flashcard deck (spaced repetition)';
      saveDeck.onclick = async function () {
        saveDeck.disabled = true;
        try {
          var res = await window.MacNotesStudy.saveAiCards(cards);
          deps.toast('Saved ' + res.added.length + ' cards to your deck' +
 (res.skipped ?'('+ res.skipped +'already there)':'') +'');
 saveDeck.textContent ='Deck saved';
        } catch (err) {
          saveDeck.disabled = false;
          deps.toast(err.message);
        }
      };
      tabs.appendChild(saveDeck);
    }
 var saveSet = el('button','choice','Save set for mock test');
    saveSet.disabled = !cards.length && !quiz.length;
    saveSet.onclick = async function () {
      var title = await new Promise(function (resolve) {
        var modal = deps.openModal('Save set for mock test', null, false,
          fullPage ? { stack: true } : null);
        var input = el('input', 'text-input');
        input.type = 'text';
        input.value = notebookTitle(notebook()) + ' set';
        input.setAttribute('aria-label', 'Set name');
        var row = el('div', 'row-gap');
        var cancel = el('button', 'pill-btn', 'Cancel');
        var save = el('button', 'pill-btn solid', 'Save set');
        cancel.onclick = function () { deps.closeModal(); resolve(null); };
        save.onclick = function () { var v = input.value; deps.closeModal(); resolve(v); };
        input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') save.onclick();
        });
        row.append(cancel, save);
        modal.body.append(input, row);
        input.focus(); input.select();
      });
      if (title == null || !title.trim()) return;
      try {
        var res = await Organizer.saveQuizSet({
          title: title.trim(), source: 'ai', cards: cards, quiz: quiz,
        });
        if (res && res.error) throw new Error(res.error);
 deps.toast('Set saved — find it under Mock test');
      } catch (e) { deps.toast(e.message); }
    };
    tabs.append(cardsTab, quizTab, saveSet);
    result.appendChild(tabs);
    var stage = el('div', 'ai-study' + (fullPage ? ' study-page-stage' : ''));
    result.appendChild(stage);

    function render() {
      cardsTab.classList.toggle('selected', mode === 'cards');
      quizTab.classList.toggle('selected', mode === 'quiz');
      stage.innerHTML = '';
      /* Full page: main column (card/quiz + controls) beside the
         card-list column. Stacked (AI panel): main IS the stage and
         the list follows the controls, exactly as before. */
      var main = fullPage ? el('div', 'study-page-main') : stage;
      if (fullPage) stage.appendChild(main);
      var currentOrig = -1;
      if (mode === 'cards') currentOrig = renderCard(main);
      else renderQuiz(main);
      if (cards.length && (fullPage || mode === 'cards')) {
        stage.appendChild(renderCardList(currentOrig));
      }
    }
    cardsTab.onclick = function () { mode = 'cards'; render(); };
    quizTab.onclick = function () { mode = 'quiz'; render(); };

    function renderKnownBar() {
      var known = knownCount();
      var bar = el('div', 'row-gap ai-actions study-known-bar');
      bar.appendChild(el('span', 'study-known-progress',
        known + ' / ' + cards.length + ' known'));
      var track = el('span', 'study-known-track');
      var fill = el('span', 'study-known-fill');
      fill.style.width = (cards.length
        ? Math.round(known / cards.length * 100) : 0) + '%';
      if (opts.color) fill.style.background = opts.color;
      track.appendChild(fill);
      bar.appendChild(track);
      var toggle = el('button',
        'pill-btn study-unknown-toggle' + (unknownOnly ? ' selected' : ''),
        unknownOnly ? 'Show all cards'
          : 'Study unknown (' + (cards.length - known) + ')');
      toggle.type = 'button';
      toggle.setAttribute('aria-pressed', unknownOnly ? 'true' : 'false');
      toggle.title = unknownOnly
        ? 'Back to every card in the set'
        : 'Study only the cards you have not marked known yet';
      toggle.onclick = function () {
        var visible = visibleOrder();
        var current = visible[cardIdx];
        unknownOnly = !unknownOnly;
        if (unknownOnly) dueOnly = false;
        var nextVisible = visibleOrder();
        var pos = nextVisible.indexOf(current);
        cardIdx = pos >= 0 ? pos : 0;
        flipped = false;
        render();
      };
      bar.appendChild(toggle);
      var due = dueCount();
      var dueToggle = el('button',
        'pill-btn study-due-toggle' + (dueOnly ? ' selected' : ''),
        dueOnly ? 'Show all cards' : 'Study due (' + due + ')');
      dueToggle.type = 'button';
      dueToggle.disabled = !dueOnly && !due;
      dueToggle.setAttribute('aria-pressed', dueOnly ? 'true' : 'false');
      dueToggle.title = dueOnly
        ? 'Back to every card in the set'
        : (due ? 'Study only the cards due for review now'
               : 'Nothing is due yet — Know cards return in 1, then 3, then 7 days');
      dueToggle.onclick = function () {
        dueOnly = !dueOnly;
        if (dueOnly) unknownOnly = false;
        cardIdx = 0;
        flipped = false;
        render();
      };
      bar.appendChild(dueToggle);
      bar.appendChild(el('span', 'study-due-count',
        due ? due + ' due now' : 'Nothing due'));
      var reset = el('button', 'pill-btn study-reset-marks', 'Reset marks');
      reset.type = 'button';
      reset.disabled = !known && !cards.some(function (c) {
        return c.srs && c.srs.level > 0;
      });
      reset.title = 'Clear every known mark and review schedule in this set';
      reset.onclick = function () {
        if (typeof window !== 'undefined' && window.confirm &&
            !window.confirm('Reset all known marks in this set? ' +
              'Every card goes back to still learning and due now.')) return;
        cards.forEach(function (c) {
          delete c.known;
          c.srs = { level: 0, dueAt: Date.now(), intervalDays: 0,
            lastReviewedAt: null };
        });
        if (opts.setId && !resetFlashcardKnown(opts.setId) && deps.toast) {
          deps.toast('Could not save the reset');
        } else if (deps.toast) {
          deps.toast('Known marks reset');
        }
        flipped = false;
        render();
      };
      bar.appendChild(reset);
      return bar;
    }

    /* Every card in the set, in saved order, with a tick on the
       known ones. Tapping a row jumps the study card to it. */
    function renderCardList(currentOrig) {
      var wrap = el('div', 'study-card-list-wrap');
      wrap.appendChild(el('p', 'study-card-list-head',
        'Cards in this set · ' + knownCount() + ' / ' + cards.length + ' known'));
      var list = el('div', 'study-card-list');
      cards.forEach(function (c, i) {
        var known = c.known === true;
        /* Row is a div holding two sibling buttons — view this card,
           and listen to it (Issue 3) — never a button in a button.
           The jump handler lives on the row so a tap anywhere but
           the speaker still jumps, exactly as before. */
        var row = el('div', 'study-card-row' + (known ? ' known' : '') +
          (i === currentOrig ? ' current' : ''));
        var main = el('button', 'study-card-row-main');
        main.type = 'button';
        main.title = (known ? 'Known' : 'Still learning') + ' · ' +
          dueLabelFor(c) + ' — tap to view this card';
        var tick = el('span', 'study-known-tick', known ? '✓' : '○');
        tick.setAttribute('aria-hidden', 'true');
        var text = el('span', 'study-card-row-text');
        text.appendChild(el('b', null,
          firstLine(c.word || c.front) || 'Card ' + (i + 1)));
        var backText = firstLine(c.meaning || c.back);
        if (backText) text.appendChild(el('small', 'muted', backText));
        main.append(tick, text,
          el('span', 'study-card-state', known ? 'Known' : 'Still learning'),
          el('span', 'study-due-state' + (isCardDue(c) ? ' due' : ''),
            dueLabelFor(c)));
        row.appendChild(main);
        if (flashcardSpeechText(c)) {
          row.appendChild(flashcardSpeakerButton(c, 'study-speak-row'));
        }
        row.onclick = function () {
          if (unknownOnly && known) unknownOnly = false;
          if (dueOnly && !isCardDue(c)) dueOnly = false;
          var pos = visibleOrder().indexOf(i);
          cardIdx = pos >= 0 ? pos : 0;
          flipped = false;
          render();
        };
        list.appendChild(row);
      });
      wrap.appendChild(list);
      return wrap;
    }

    function markCard(known) {
      var visible = visibleOrder();
      var orig = visible[cardIdx];
      if (orig == null || !cards[orig]) return;
      cards[orig].srs = scheduleCardSrs(cards[orig], known);
      if (known) cards[orig].known = true;
      else delete cards[orig].known;
      if (opts.setId &&
          !setFlashcardCardKnown(opts.setId, orig, known) && deps.toast) {
        deps.toast('Could not save that mark');
      }
      flipped = false;
      /* Move on to the next card. In unknown-only mode a card just
         marked known drops out, so the next unknown slides into
         this spot; marking still learning steps past it instead. */
      var nextVisible = visibleOrder();
      if (dueOnly || (unknownOnly && known)) {
        if (cardIdx > nextVisible.length - 1) {
          cardIdx = Math.max(0, nextVisible.length - 1);
        }
      } else if (cardIdx < nextVisible.length - 1) {
        cardIdx++;
      }
      render();
    }

    function renderCard(stage) {
      var visible = visibleOrder();
      if (cardIdx > visible.length - 1) {
        cardIdx = Math.max(0, visible.length - 1);
      }
      stage.appendChild(renderKnownBar());
      if (!visible.length) {
        /* Filtered view with nothing left: all known, or none due. */
        var done = el('div', 'ai-quiz-done study-all-known');
        done.appendChild(el('h4', 'ai-heading', dueOnly
          ? '✓ All caught up — nothing due'
          : '✓ You know every card!'));
        done.appendChild(el('p', null, dueOnly
          ? 'Every card in this set is scheduled for later. Know cards ' +
            'come back after 1, then 3, then 7 days; still-learning ' +
            'cards come back tomorrow.'
          : 'All ' + cards.length + (cards.length === 1 ? ' card' : ' cards') +
            ' in this set ' + (cards.length === 1 ? 'is' : 'are') +
            ' marked known. Nice work — show all cards to review them ' +
            'again, or reset the marks to start over.'));
        var showAll = el('button', 'pill-btn solid', 'Show all cards');
        showAll.type = 'button';
        showAll.onclick = function () {
          unknownOnly = false; dueOnly = false;
          cardIdx = 0; flipped = false; render();
        };
        done.appendChild(showAll);
        stage.appendChild(done);
        return -1;
      }
      var origIdx = visible[cardIdx];
      var card = cards[origIdx];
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
      if (card.known === true) {
        front.appendChild(el('span', 'study-known-badge', '✓ Known'));
        back.appendChild(el('span', 'study-known-badge', '✓ Known'));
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
      flip.onclick = function () {
        flipped = !flipped;
        flip.classList.toggle('flipped', flipped);
        if (flipped && deps.onActivity) deps.onActivity('flashcard', 1);
      };
      /* Speaker sits on the card's corner, outside the flip button
         itself, so listening never flips the card (Issue 3). */
      var flipWrap = el('div', 'ai-flip-wrap');
      flipWrap.appendChild(flip);
      if (flashcardSpeechText(card)) {
        flipWrap.appendChild(
          flashcardSpeakerButton(card, 'study-speak-card'));
      }
      stage.appendChild(flipWrap);

      var markRow = el('div', 'row-gap ai-actions study-mark-row');
      var still = el('button', 'pill-btn study-mark-btn study-mark-still' +
        (card.known === true ? '' : ' selected'), 'Still learning');
      still.type = 'button';
      still.setAttribute('aria-pressed',
        card.known === true ? 'false' : 'true');
      still.title = 'Still learning — this card comes back tomorrow';
      still.onclick = function () { markCard(false); };
      var know = el('button', 'pill-btn study-mark-btn study-mark-know' +
        (card.known === true ? ' selected' : ''), '✓ Know');
      know.type = 'button';
      know.setAttribute('aria-pressed',
        card.known === true ? 'true' : 'false');
      know.title = 'Know — next review in 1, then 3, then 7 days';
      know.onclick = function () { markCard(true); };
      markRow.append(still, know);
      stage.appendChild(markRow);

      var nav = el('div', 'row-gap ai-actions ai-study-nav');
      var prev = el('button', 'pill-btn', '‹ Prev');
      prev.disabled = cardIdx === 0;
      prev.onclick = function () { cardIdx--; flipped = false; render(); };
      var counter = el('span', 'muted',
        (cardIdx + 1) + ' / ' + visible.length +
        (unknownOnly ? ' unknown' : dueOnly ? ' due' : ''));
      var next = el('button', 'pill-btn', 'Next ›');
      next.disabled = cardIdx >= visible.length - 1;
      next.onclick = function () { cardIdx++; flipped = false; render(); };
      var shuffle = el('button', 'pill-btn', ' Shuffle');
      shuffle.onclick = function () {
        for (var i = order.length - 1; i > 0; i--) {
          var j = Math.floor(Math.random() * (i + 1));
          var tmp = order[i]; order[i] = order[j]; order[j] = tmp;
        }
        cardIdx = 0; flipped = false; render();
      };
      nav.append(prev, counter, next, shuffle);
      stage.appendChild(nav);
      return origIdx;
    }

    function renderQuiz(stage) {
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
    if (set.cards.length) {
      parts.push(set.cards.length + (set.cards.length === 1 ? ' card' : ' cards'));
      parts.push(flashcardKnownCount(set) + '/' + set.cards.length + ' known');
      var due = flashcardDueCount(set);
      parts.push(due ? due + ' due now' : 'nothing due');
    }
    if (set.quiz.length) parts.push(set.quiz.length + (set.quiz.length === 1 ? ' quiz question' : ' quiz questions'));
    parts.push(set.source === 'manual' ? 'added by you' :
      (set.scope === 'page' ? 'AI · from one page' : 'AI · whole notebook'));
    parts.push(new Date(set.createdAt).toLocaleDateString('en-GB',
      { day: 'numeric', month: 'short', year: 'numeric' }));
    return parts.join(' · ');
  }
  var FLASHCARD_TEMPLATE_EXAMPLE =
    'laptop : a small portable computer\n' +
    'mouse - a device you move to control the pointer\n\n' +
    'library\n' +
    'a place where you can borrow books\n' +
    'The library closes at nine tonight.\n\n' +
    'apple\n/AP-uhl/\na round fruit with red or green skin\n' +
    'She eats an apple every morning.';
  function openFlashcardLibrary() {
    var modal = deps.openModal(' Flashcard sets',
     'Folders on your desk, each holding about ' + FLASHCARD_FOLDER_SET_CAP +
     ' sets. Open a folder to study or add a set of your own.', true);
    /* 1.6: Flashcard sets is a full-page screen, not a modal window
       over the room (the cramped dialog clipped the card list).
       The class turns the dialog into the whole window; Back to
       room sits top-right (see .flashcard-page in styles.css). */
    if (modal.box && modal.box.classList) {
      modal.box.classList.add('flashcard-page');
      if (modal.box.parentElement) {
        modal.box.parentElement.classList.add('flashcard-page-backdrop');
      }
    }
    var close = el('button', 'pill-btn flashcard-back-room', '← Back to room');
    close.onclick = deps.closeModal;
    modal.actions.appendChild(close);
    /* Set just saved from "+ New set": its row wears a NEW label
       until the owner leaves this folder view (All folders, Study,
       or + New set again). */
    var highlightSetId = null;
    /* Only the study screen locks the page scroll (its card list
       scrolls in its own column); folder / form / edit screens
       scroll the page body as before. */
    function setStudyPage(on) {
      modal.body.classList.toggle('flashcard-study-body', !!on);
      modal.body.scrollTop = 0;
    }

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
      highlightSetId = null;
      setStudyPage(false);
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

      var totalDue = sets.reduce(function (n, set) {
        return n + flashcardDueCount(set);
      }, 0);
      if (sets.length) {
        var dueBanner = el('div', 'study-due-banner');
        dueBanner.appendChild(el('span', null, totalDue
          ? '⏰ ' + totalDue + (totalDue === 1 ? ' card is' : ' cards are') +
            ' due for review'
          : '✓ Nothing due — you are all caught up'));
        if (totalDue) {
          var studyDueBtn = el('button', 'pill-btn solid', 'Study due');
          studyDueBtn.type = 'button';
          studyDueBtn.title = 'Study the due cards in the first set that has any';
          studyDueBtn.onclick = function () {
            var target = sets.filter(function (set) {
              return flashcardDueCount(set) > 0;
            })[0];
            if (target) {
              renderSet(target, target.folderId || null, { dueOnly: true });
            }
          };
          dueBanner.appendChild(studyDueBtn);
        }
        modal.body.appendChild(dueBanner);
      }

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
        var folderSets = flashcardSetsInFolder(folder.id, sets, folders);
        var count = folderSets.length;
        var folderDue = folderSets.reduce(function (n, set) {
          return n + flashcardDueCount(set);
        }, 0);
        var card = el('button', 'study-folder-card');
        card.type = 'button';
        var spine = el('span', 'study-folder-spine');
        spine.style.background = folder.color;
        var text = el('span', 'study-folder-text');
        text.appendChild(el('b', null, folder.name));
        text.appendChild(el('small', 'muted',
          count + ' / ' + FLASHCARD_FOLDER_SET_CAP + ' sets' +
          (folderDue ? ' · ' + folderDue + ' due' : '')));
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
        var looseDue = loose.reduce(function (n, set) {
          return n + flashcardDueCount(set);
        }, 0);
        looseText.appendChild(el('small', 'muted', loose.length +
          (loose.length === 1 ? ' set' : ' sets') +
          (looseDue ? ' · ' + looseDue + ' due' : '') +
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
      setStudyPage(false);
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
          ? 'This folder is empty. Tap “+ New set” and type your cards — ' +
            'one line each ("word : meaning"), or 3/4-line blocks.'
          : 'No loose sets right now.'));
        modal.body.appendChild(empty);
        return;
      }
      var list = el('div', 'study-set-list');
      sets.forEach(function (set) {
        var isNew = set.id === highlightSetId;
        var row = el('div', 'study-set-row' + (isNew ? ' study-set-row-new' : ''));
        var spine = el('span', 'study-set-spine');
        spine.style.background = set.color;
        var grow = el('div', 'grow');
        var titleRow = el('span', 'study-set-title-row');
        titleRow.appendChild(el('b', null, set.title));
        if (isNew) titleRow.appendChild(el('span', 'study-new-badge', 'NEW'));
        grow.appendChild(titleRow);
        grow.appendChild(el('small', 'muted', flashcardSetMeta(set)));
        if (set.cards.length) {
          var known = flashcardKnownCount(set);
          var prog = el('span', 'study-set-progress');
          prog.title = known + ' of ' + set.cards.length + ' cards known';
          var track = el('span', 'study-known-track');
          var fill = el('span', 'study-known-fill');
          fill.style.width =
            Math.round(known / set.cards.length * 100) + '%';
          fill.style.background = set.color;
          track.appendChild(fill);
          prog.appendChild(track);
          grow.appendChild(prog);
        }
        var study = el('button', 'pill-btn solid', 'Study');
        study.onclick = function () { renderSet(set, folderId); };
        row.append(spine, grow, study);
        var setDue = flashcardDueCount(set);
        if (setDue > 0) {
          var studyDue = el('button', 'pill-btn study-due-btn',
            'Study due (' + setDue + ')');
          studyDue.type = 'button';
          studyDue.title = 'Study only the cards due for review now';
          studyDue.onclick = function () {
            renderSet(set, folderId, { dueOnly: true });
          };
          row.appendChild(studyDue);
        }
        if (set.cards.length &&
            flashcardKnownCount(set) < set.cards.length) {
          var studyUnknown = el('button', 'pill-btn', 'Study unknown');
          studyUnknown.title =
            'Study only the cards not marked known yet';
          studyUnknown.onclick = function () {
            renderSet(set, folderId, { unknownOnly: true });
          };
          row.appendChild(studyUnknown);
        }
        row.appendChild(flashcardExportButton(set));
        var editCards = el('button', 'pill-btn', 'Edit cards');
        editCards.title = 'Add, edit or delete cards in this set';
        editCards.onclick = function () { renderEditSet(set.id, folderId); };
        row.appendChild(editCards);
        var del = el('button', 'pill-btn danger', 'Delete');
        del.onclick = function () {
          if (typeof window !== 'undefined' && window.confirm &&
              !window.confirm('Delete the flashcard set “' + set.title + '”?')) return;
          deleteFlashcardSet(set.id);
          deps.toast('Flashcard set deleted');
          renderFolder(folderId);
        };
        row.appendChild(del);
        list.appendChild(row);
      });
      modal.body.appendChild(list);
    }

    /* ----- add a set by hand, inside a folder -----
       Save is ALWAYS clickable: an invalid save explains itself in
       red right beside the Save row (and selects the first bad
       line) instead of sitting silently disabled. Typed title,
       cards and colour auto-save as a per-folder draft, so Cancel,
       the back button and the modal X never lose work. */
    function renderNewSet(folderId) {
      setStudyPage(false);
      var folder = folderById(folderId);
      if (!folder) { renderFolders(); return; }
      highlightSetId = null;
      modal.body.innerHTML = '';
      modal.body.appendChild(headRow('‹ ' + shortLabel(folder.name),
        function () { renderFolder(folder.id); },
        'New set', 'in “' + folder.name + '”', folder.color));

      var draft = loadFlashcardDraft(folder.id);
      var draftNote = el('div', 'study-draft-note hidden');
      modal.body.appendChild(draftNote);

      var titleInput = el('input', 'study-name-input study-set-title');
      titleInput.type = 'text';
      titleInput.placeholder = 'Set title, e.g. Topic 1 — Computer types';
      titleInput.maxLength = 200;
      if (draft) titleInput.value = draft.title;
      modal.body.appendChild(el('label', 'ai-setting-label', 'Set title'));
      modal.body.appendChild(titleInput);

      var color = draft ? draft.color : FLASHCARD_DEFAULT_COLOR;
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
          b.onclick = function () {
            color = hex; paintColors(); paintPreview(); keepDraft();
          };
          colorRow.appendChild(b);
        });
        var custom = el('input', 'swatch-input');
        custom.type = 'color';
        custom.value = color;
        custom.title = 'Custom colour';
        custom.oninput = function () {
          color = custom.value.toUpperCase(); paintPreview(); keepDraft();
        };
        colorRow.appendChild(custom);
      }
      paintColors();

      var guide = el('div', 'study-template-guide');
      guide.appendChild(el('b', null, 'Type your cards in any of these ' +
        'formats — you can mix them:'));
      var guideList = el('ul', 'study-template-lines study-format-lines');
      [
        'One line:  laptop : a small portable computer',
        'One line:  laptop - a small portable computer',
        'One line with a Tab between the word and the meaning',
        '3 lines: Word / Meaning / Example, then a blank line',
        '4 lines: Word / Pronunciation / Meaning / Example, then a blank line',
      ].forEach(function (line) { guideList.appendChild(el('li', null, line)); });
      guide.appendChild(guideList);
      guide.appendChild(el('p', 'muted small',
        'Front of the card: word + pronunciation. Back: meaning + example. ' +
        'Put a blank line before and after each 3/4-line block card.'));
      var examplePre = el('pre', 'study-template-example', FLASHCARD_TEMPLATE_EXAMPLE);
      guide.appendChild(examplePre);
      var insertExample = el('button', 'pill-btn', 'Insert this example');
      guide.appendChild(insertExample);
      modal.body.appendChild(guide);

      var area = el('textarea', 'ai-textarea study-template-input');
      area.rows = 8;
      area.spellcheck = false;
      area.placeholder = FLASHCARD_TEMPLATE_EXAMPLE;
      if (draft) area.value = draft.text;
      modal.body.appendChild(el('label', 'ai-setting-label', 'Your cards'));
      modal.body.appendChild(area);
      insertExample.onclick = function () {
        area.value = FLASHCARD_TEMPLATE_EXAMPLE;
        paintPreview();
        keepDraft();
        area.focus();
      };

      var preview = el('div', 'study-template-preview');
      modal.body.appendChild(preview);

      var saveRow = el('div', 'row-gap ai-actions study-save-row');
      var save = el('button', 'pill-btn solid', 'Save set');
      save.type = 'button';
      var cancel = el('button', 'pill-btn', 'Cancel');
      cancel.type = 'button';
      var readyCount = el('span', 'study-save-count', '0 cards ready');
      saveRow.append(save, cancel, readyCount);
      /* Error sits directly above the Save row so scrolling Save
         into view always shows why it did not save. */
      var saveError = el('div', 'study-save-error hidden');
      saveError.setAttribute('role', 'alert');
      modal.body.appendChild(saveError);
      modal.body.appendChild(saveRow);

      function keepDraft() {
        saveFlashcardDraft(folder.id, {
          title: titleInput.value, text: area.value, color: color,
        });
      }
      if (draft) {
        draftNote.appendChild(el('span', null,
          'Draft restored — your typed title and cards were kept from last time.'));
        var discard = el('button', 'pill-btn study-draft-discard', 'Discard draft');
        discard.type = 'button';
        discard.onclick = function () {
          clearFlashcardDraft(folder.id);
          titleInput.value = '';
          area.value = '';
          draftNote.classList.add('hidden');
          draftNote.innerHTML = '';
          paintPreview();
          titleInput.focus();
        };
        draftNote.appendChild(discard);
        draftNote.classList.remove('hidden');
      }
      cancel.onclick = function () {
        keepDraft();
        if (titleInput.value.trim() || area.value.trim()) {
          deps.toast('Draft kept — open “+ New set” in “' + folder.name +
            '” to carry on');
        }
        renderFolder(folder.id);
      };

      var saveErrorShown = false;
      function paintSaveError(parsed) {
        var problems = [];
        if (!titleInput.value.trim()) {
          problems.push('Give the set a title first (the box at the top).');
        }
        parsed.errors.forEach(function (err) { problems.push(err.message); });
        if (!problems.length) {
          saveError.classList.add('hidden');
          saveError.innerHTML = '';
          saveErrorShown = false;
          return;
        }
        saveError.innerHTML = '';
        saveError.appendChild(el('b', null, 'Not saved yet — '));
        saveError.appendChild(document.createTextNode(problems.join(' ')));
        saveError.classList.remove('hidden');
        saveErrorShown = true;
      }
      function paintPreview() {
        var parsed = parseFlashcardTemplate(area.value);
        preview.innerHTML = '';
        if (!area.value.trim()) {
          preview.appendChild(el('p', 'muted small',
            'Preview: type or paste your cards above and they will appear here.'));
        } else {
          parsed.errors.forEach(function (err) {
            preview.appendChild(el('p', 'study-template-error', err.message));
          });
          parsed.warnings.forEach(function (warn) {
            preview.appendChild(el('p', 'study-template-warning', warn.message));
          });
          if (parsed.cards.length) {
            var mini = el('div', 'study-preview-list');
            parsed.cards.slice(0, 5).forEach(function (card) {
              var row = el('div', 'study-preview-row');
              row.style.borderLeftColor = color;
              var front = el('span', 'study-preview-front');
              front.appendChild(el('b', null, card.word));
              if (card.pronunciation) {
                front.appendChild(el('small', 'muted', card.pronunciation));
              }
              var back = el('span', 'study-preview-back');
              back.appendChild(el('span', null, card.meaning));
              if (card.example) back.appendChild(el('small', 'muted', card.example));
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
        readyCount.textContent = parsed.cards.length +
          (parsed.cards.length === 1 ? ' card ready' : ' cards ready') +
          (parsed.errors.length && area.value.trim() ? ' — fix the lines above' : '');
        readyCount.classList.toggle('study-save-count-bad',
          !!(parsed.errors.length && area.value.trim()));
        titleInput.classList.toggle('study-input-error',
          saveErrorShown && !titleInput.value.trim());
        area.classList.toggle('study-input-error',
          saveErrorShown && parsed.errors.length > 0);
        if (saveErrorShown) paintSaveError(parsed);
        return parsed;
      }
      function selectErrorLine(line) {
        var lines = area.value.split('\n');
        var start = 0;
        for (var i = 0; i < line - 1 && i < lines.length; i++) {
          start += lines[i].length + 1;
        }
        var end = start + (lines[line - 1] || '').length;
        area.focus();
        try { area.setSelectionRange(start, end); } catch (e) { /* older WebKit */ }
        var lineHeight = parseFloat(
          window.getComputedStyle(area).lineHeight) || 21;
        area.scrollTop = Math.max(0, (line - 2) * lineHeight);
        area.scrollIntoView({ block: 'center' });
      }
      area.addEventListener('input', function () { paintPreview(); keepDraft(); });
      titleInput.addEventListener('input', function () { paintPreview(); keepDraft(); });
      paintPreview();
      save.onclick = function () {
        var parsed = paintPreview();
        if (!titleInput.value.trim() || !parsed.ok) {
          paintSaveError(parsed);
          paintPreview();
          saveError.scrollIntoView({ block: 'nearest' });
          if (!titleInput.value.trim()) {
            titleInput.focus();
            titleInput.scrollIntoView({ block: 'center' });
          } else if (parsed.errors.length) {
            selectErrorLine(parsed.errors[0].line);
            saveError.scrollIntoView({ block: 'nearest' });
          }
          return;
        }
        var out = addManualFlashcardSet({
          title: titleInput.value, color: color,
          folderId: folder.id, text: area.value,
        });
        if (!out.set) {
          saveError.innerHTML = '';
          saveError.appendChild(el('b', null, 'Not saved yet — '));
          saveError.appendChild(document.createTextNode(
            out.error || 'Could not save the set.'));
          saveError.classList.remove('hidden');
          saveErrorShown = true;
          saveError.scrollIntoView({ block: 'nearest' });
          return;
        }
        clearFlashcardDraft(folder.id);
        highlightSetId = out.set.id;
        deps.toast('Set “' + out.set.title + '” saved in “' + folder.name + '”');
        renderFolder(folder.id);
      };
      titleInput.focus();
    }

    function renderSet(set, folderId, studyOpts) {
      var unknownOnly = studyOpts === true ||
        !!(studyOpts && studyOpts.unknownOnly);
      var dueOnly = !!(studyOpts && studyOpts.dueOnly);
      highlightSetId = null;
      /* Always study the stored copy, so cards edited a moment ago
         (and their counts / known progress) are what shows here. */
      set = storedFlashcardSet(set.id) || set;
      modal.body.innerHTML = '';
      setStudyPage(true);
      var folder = folderId ? folderById(folderId) : null;
      var head = headRow(
        folder ? '‹ ' + shortLabel(folder.name) : '‹ Loose sets',
        function () { renderFolder(folderId); },
        set.title, flashcardSetMeta(set), set.color);
      head.classList.add('study-page-head');
      /* Edit cards shares the folder/set row, pushed to the right
         edge (approved 1.6 demo), instead of its own row. */
      var editCards = el('button', 'pill-btn study-page-edit', 'Edit cards');
      editCards.type = 'button';
      editCards.title = 'Add, edit or delete cards in this set';
      editCards.onclick = function () {
        renderEditSet(set.id, folderId,
          { fromStudy: true, unknownOnly: !!unknownOnly, dueOnly: dueOnly });
      };
      head.appendChild(flashcardExportButton(set, 'study-page-export'));
      head.appendChild(editCards);
      modal.body.appendChild(head);
      var stage = el('div', 'study-page-wrap');
      modal.body.appendChild(stage);
      renderStudy(stage, set.cards.slice(), set.quiz.slice(),
        { color: set.color, setId: set.id, unknownOnly: !!unknownOnly,
          dueOnly: dueOnly, fullPage: true });
    }

    /* ----- edit the cards in one saved set -----
       One card at a time, saved straight away: Add / Save card /
       Delete write to storage immediately and this screen (and
       the folder and study views behind it) re-reads the set, so
       card counts and known progress are never stale. Know /
       Still learning marks are shown on each row and are kept —
       including on the card being edited. */
    function renderEditSet(setId, folderId, opts) {
      setStudyPage(false);
      opts = opts || {};
      highlightSetId = null;
      var set = storedFlashcardSet(setId);
      if (!set) { renderFolder(folderId); return; }
      var folder = folderId ? folderById(folderId) : null;
      modal.body.innerHTML = '';
      modal.body.appendChild(headRow(
        opts.fromStudy ? '‹ Back to study'
          : (folder ? '‹ ' + shortLabel(folder.name) : '‹ Loose sets'),
        function () {
          if (opts.fromStudy) {
            renderSet(set, folderId,
              { unknownOnly: opts.unknownOnly, dueOnly: opts.dueOnly });
          }
          else renderFolder(folderId);
        },
        set.title, 'Edit cards · ' + flashcardSetMeta(set), set.color));

      var actions = el('div', 'row-gap ai-actions study-edit-actions');
      var addCard = el('button', 'pill-btn solid', '+ Add card');
      addCard.type = 'button';
      addCard.disabled = set.cards.length >= FLASHCARD_CARD_CAP;
      addCard.onclick = function () { showCardForm(null); };
      actions.appendChild(addCard);
      actions.appendChild(el('span', 'muted small',
        addCard.disabled
          ? 'This set is full (' + FLASHCARD_CARD_CAP + ' cards).'
          : 'Changes save straight away. Known marks stay as they are.'));
      if (set.cards.length) {
        var known = flashcardKnownCount(set);
        var prog = el('span', 'study-set-progress study-edit-progress');
        prog.title = known + ' of ' + set.cards.length + ' cards known';
        var track = el('span', 'study-known-track');
        var fill = el('span', 'study-known-fill');
        fill.style.width = Math.round(known / set.cards.length * 100) + '%';
        fill.style.background = set.color;
        track.appendChild(fill);
        prog.appendChild(track);
        actions.appendChild(prog);
      }
      modal.body.appendChild(actions);

      var formSlot = el('div');
      modal.body.appendChild(formSlot);

      function firstLine(v) { return String(v || '').split('\n')[0].trim(); }
      function refresh(highlightIndex) {
        renderEditSet(setId, folderId, {
          fromStudy: opts.fromStudy,
          unknownOnly: opts.unknownOnly,
          dueOnly: opts.dueOnly,
          highlightIndex: highlightIndex,
          scrollTop: modal.body.scrollTop,
        });
      }
      function showCardForm(index) {
        var existing = index == null ? null : set.cards[index];
        var fields = existing ? flashcardCardFields(existing)
          : { front: '', back: '', pronunciation: '', example: '',
              vocab: set.source === 'manual' ||
                set.cards.some(isVocabFlashcard) };
        formSlot.innerHTML = '';
        var form = el('div', 'study-edit-form');
        form.style.borderLeftColor = set.color;
        form.appendChild(el('b', 'study-edit-form-title',
          existing ? 'Edit card ' + (index + 1) + ' of ' + set.cards.length
                   : 'New card'));
        if (existing) {
          form.appendChild(el('span', 'muted small',
            existing.known === true
              ? 'Marked known — editing keeps that mark.'
              : 'Still learning — editing keeps that mark.'));
        }
        var grid = el('div', 'study-edit-grid');
        function field(label, value, multiline, placeholder) {
          var wrap = el('div', 'study-edit-field');
          wrap.appendChild(el('label', 'ai-setting-label', label));
          var input = el(multiline ? 'textarea' : 'input',
            'study-edit-input');
          if (multiline) input.rows = 2;
          else input.type = 'text';
          input.value = value;
          input.placeholder = placeholder || '';
          input.setAttribute('aria-label', label);
          wrap.appendChild(input);
          grid.appendChild(wrap);
          return input;
        }
        var frontInput = field(fields.vocab ? 'Word' : 'Front',
          fields.front, true,
          fields.vocab ? 'e.g. laptop' : 'Question on the front of the card');
        var pronInput = field('Pronunciation (optional)',
          fields.pronunciation, false, 'e.g. /LAP-top/');
        var backInput = field(fields.vocab ? 'Meaning' : 'Back',
          fields.back, true,
          fields.vocab ? 'What the word means'
                       : 'Answer on the back of the card');
        var exampleInput = field('Example (optional)',
          fields.example, true, 'A sentence using it');
        form.appendChild(grid);
        if (!fields.vocab) {
          form.appendChild(el('p', 'muted small',
            'Add a pronunciation or an example and this becomes a word ' +
            'card: word + pronunciation on the front, meaning + example ' +
            'on the back.'));
        }
        var error = el('p', 'study-form-error hidden');
        error.setAttribute('role', 'alert');
        form.appendChild(error);
        var row = el('div', 'row-gap ai-actions');
        var save = el('button', 'pill-btn solid',
          existing ? 'Save card' : 'Add card');
        save.type = 'button';
        var cancel = el('button', 'pill-btn', 'Cancel');
        cancel.type = 'button';
        cancel.onclick = function () { formSlot.innerHTML = ''; };
        save.onclick = function () {
          var input = {
            front: frontInput.value, back: backInput.value,
            pronunciation: pronInput.value, example: exampleInput.value,
          };
          var out = existing
            ? updateFlashcardCard(setId, index, input)
            : addFlashcardCard(setId, input);
          if (!out.set) {
            error.textContent = out.error || 'Could not save the card.';
            error.classList.remove('hidden');
            (frontInput.value.trim() ? backInput : frontInput).focus();
            return;
          }
          deps.toast(existing ? 'Card saved' : 'Card added to “' +
            set.title + '”');
          refresh(out.index);
        };
        row.append(save, cancel);
        form.appendChild(row);
        formSlot.appendChild(form);
        form.scrollIntoView({ block: 'nearest' });
        frontInput.focus();
      }

      if (!set.cards.length) {
        var empty = el('div', 'ai-empty study-empty');
        empty.appendChild(el('p', null,
          'No cards in this set yet. Tap “+ Add card” to add the first one.'));
        modal.body.appendChild(empty);
      } else {
        var list = el('div', 'study-edit-list');
        set.cards.forEach(function (card, i) {
          var knownCard = card.known === true;
          var row = el('div', 'study-edit-row' +
            (i === opts.highlightIndex ? ' study-edit-row-highlight' : ''));
          row.style.borderLeftColor = set.color;
          var tick = el('span', 'study-known-tick', knownCard ? '✓' : '○');
          tick.setAttribute('aria-hidden', 'true');
          var text = el('span', 'study-edit-row-text');
          var frontText = el('b', null,
            firstLine(card.word || card.front) || 'Card ' + (i + 1));
          text.appendChild(frontText);
          if (card.pronunciation) {
            text.appendChild(el('small', 'muted', card.pronunciation));
          }
          var backText = firstLine(card.meaning || card.back);
          if (backText) text.appendChild(el('small', 'muted', backText));
          if (card.example) {
            text.appendChild(el('small',
              'muted study-edit-example', card.example));
          }
          var edit = el('button', 'pill-btn', 'Edit');
          edit.type = 'button';
          edit.title = 'Edit this card';
          edit.onclick = function () { showCardForm(i); };
          var del = el('button', 'pill-btn danger', 'Delete');
          del.type = 'button';
          del.title = 'Delete this card';
          del.onclick = function () {
            if (set.cards.length <= 1) {
              deps.toast('A set needs at least one card — ' +
                'delete the whole set instead.');
              return;
            }
            var label = firstLine(card.word || card.front) ||
              'card ' + (i + 1);
            if (typeof window !== 'undefined' && window.confirm &&
                !window.confirm('Delete the card “' + label +
                  '” from this set?')) return;
            var out = deleteFlashcardCard(setId, i);
            if (!out.set) {
              deps.toast(out.error || 'Could not delete the card');
              refresh(-1);
              return;
            }
            deps.toast('Card deleted');
            refresh(-1);
          };
          row.append(tick, text,
            el('span', 'study-card-state',
              knownCard ? 'Known' : 'Still learning'),
            edit, del);
          list.appendChild(row);
        });
        modal.body.appendChild(list);
        if (set.cards.length === 1) {
          modal.body.appendChild(el('p', 'muted small',
            'This is the only card in the set, so it cannot be deleted ' +
            'on its own — delete the whole set from the folder instead.'));
        }
      }
      if (opts.scrollTop) modal.body.scrollTop = opts.scrollTop;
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
    if (!text) { showNoText(result, actionBtns, function () { runMindMap(result, actionBtns); }, 'mindmap'); return; }
    setBusy(true, actionBtns);
    showLoading(result, 'Drawing a mind map of ' + scopeLabel(nb) + '\u2026');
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
 result.appendChild(el('h4','ai-heading','Mind map —'+ map.title));
    result.appendChild(el('p', 'muted small',
      'Drag to pan, scroll to zoom, click a node with ＋/− to fold its branch.'));

    var toolbar = el('div', 'row-gap ai-actions');
    var radialBtn = el('button', 'choice selected', 'Radial');
 var treeBtn = el('button','choice','Tree');
    var zoomOut = el('button', 'pill-btn', '−');
    var zoomIn = el('button', 'pill-btn', '＋');
    var reset = el('button', 'pill-btn', 'Reset view');
 var exportBtn = el('button','pill-btn','Export PNG');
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
 if (saved) deps.toast('Mind map PNG exported');
      } else {
        var a = document.createElement('a');
        a.href = dataUrl; a.download = name; a.click();
      }
    };
    saveBtn.onclick = async function () {
      if (!deps.insertImage) { deps.toast('Saving into the notebook needs a newer CozyInk'); return; }
      var dataUrl = renderPngCanvas().toDataURL('image/png');
      await deps.insertImage('mind-map.png', dataUrl);
 deps.toast('Mind map saved onto this page');
      deps.closeModal();
    };

    requestAnimationFrame(function () { centerView(); draw(); });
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
 bits.push('Next exam:'+ next.title +'on'+ next.date +
        ' (' + next.daysLeft + ' day' + (next.daysLeft === 1 ? '' : 's') + ' left)');
    } else {
 bits.push('No exam date found in your calendar yet — add one there and I will count down to it');
    }
    if (ctx.flashcards) {
 bits.push(''+ ctx.flashcards.due +'of'+ ctx.flashcards.total +'flashcards due');
      if (ctx.flashcards.weakAreas.length) {
        bits.push('Weak areas: ' + ctx.flashcards.weakAreas.join('; '));
      }
    }
    return bits.join(' · ');
  }

  /* Multi-turn study-advisor chat; same shared input + Send as Ask,
     notes from exactly the picked scope (this page / whole notebook
     / page range). */
  function runAdvisor(result, actionBtns, chat) {
    var nb = notebook(); if (!nb) return false;
    deps.syncCurrentPage();
    var history = chatHistory(advisorByNotebook, nb);
    var context = null;

    result.innerHTML = '';
    var contextLine = el('p', 'muted small ai-advisor-context', 'Checking your calendar and flashcards\u2026');
    result.appendChild(contextLine);
    var suggestions = el('div', 'row-gap ai-actions ai-suggestions');
    result.appendChild(suggestions);
    var log = el('div', 'ai-chat-log');
    result.appendChild(log);
    var chrome = chatChrome(result, 'advisor', chat,
      'Ask for a revision plan from ' + chatScopeLabel(nb) +
      ', or what to study next\u2026');
    var input = chrome.input;
    var sendBtn = chrome.sendBtn;

    function planActions(text) {
      var row = el('div', 'row-gap ai-actions ai-plan-actions');
 var copyBtn = el('button','pill-btn','Copy');
      copyBtn.onclick = function () { copyText(text, 'Plan'); };
 var saveBtn = el('button','pill-btn','Save to this page');
      saveBtn.title = 'Insert this plan as a text box on the current page';
      saveBtn.onclick = function () {
        deps.insertTextBox(text);
 deps.toast('Saved as a text box on this page');
      };
      row.append(copyBtn, saveBtn);
      if (window.Organizer && typeof window.Organizer.addPinNote === 'function') {
 var pinBtn = el('button','pill-btn','Pin to pinboard');
        pinBtn.onclick = async function () {
          pinBtn.disabled = true;
          try {
 var pinned ='Study plan —'+ notebookTitle(nb) +'\n'+
              (text.length > 700 ? text.slice(0, 700) + '…' : text);
            await window.Organizer.addPinNote(pinned, '#FFC9D6', 24, 24);
 deps.toast('Pinned to your pinboard');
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
      bubble('model', 'Hi! I can build you a revision plan from ' +
        chatScopeLabel(nb) + ', your exam dates and your flashcards. ' +
        'Tap a suggestion below or ask your own question.');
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
      var streamBubble = null;
      var streamView = makeStreamView(function (partial) {
        if (!streamBubble) {
          thinking.remove();
          streamBubble = el('div', 'ai-bubble model ai-streaming');
          log.appendChild(streamBubble);
        }
        renderRichText(streamBubble, partial);
        log.scrollTop = log.scrollHeight;
      });
      try {
        deps.syncCurrentPage();
        if (!context) context = await fetchAdvisorContext(nb);
        var out = await callAiStream('advisor', {
          title: notebookTitle(nb),
          text: collectChatText(nb),
          context: context,
          history: history.slice(-10),
          question: q,
        }, streamView.push);
        streamView.stop();
        thinking.remove();
        if (streamBubble) streamBubble.remove();
        history.push({ role: 'user', text: q }, { role: 'model', text: out.text });
        if (history.length > 40) history.splice(0, history.length - 40);
        bubble('model', out.text);
      } catch (err) {
        streamView.stop();
        thinking.remove();
        if (streamBubble) streamBubble.remove();
        var errBubble = el('div', 'ai-bubble model');
 errBubble.appendChild(el('p','ai-para',''+ (err.message || String(err))));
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
    chrome.register(send);
    return true;
  }

  /* ---------------- AI panel ----------------
     ONE tool row, ONE scope row, ONE bottom area. (The old panel
     stacked a four-tab bar, per-tab panels AND two appended action
     rows, so most tools appeared two or three times.)
       - Six tools in a single grid: Recognize handwriting /
         Summarize / Ask a question / Flashcards & quiz / Mind map /
         Study advisor. Clicking a run-tool runs it; clicking Ask or
         Study advisor opens its chat. The picked tool stays lit.
       - Scope: This page / Whole notebook / Page range (From-to).
         Summarize, Flashcards, Mind map, Ask and Study advisor all
         use exactly the picked scope; Recognize always uses the
         current page. Changing scope never sends anything by itself —
         notes leave only when a tool button (or Send) is pressed.
       - Bottom area: each tool keeps its own result there (switching
         tools and back does not lose it or re-call the AI); Ask and
         Study advisor show their multi-turn chat log there, with the
         shared input + Send row underneath. */
  async function openPanel() {
    var nb = notebook();
    if (!nb) { deps.toast('Open a notebook first, then tap AI'); return; }
    var modal = deps.openModal('AI tools',
      'Your notes are sent to your AI provider only when you press an AI button. ' +
      'Provider, endpoint and model live in Settings > AI.', true);

    var banner = el('div', 'ai-banner muted small', 'Checking AI setup\u2026');
    modal.body.appendChild(banner);

    var TOOLS = [
      { id: 'recognize', label: 'Recognize handwriting',
        title: 'Transcribe the handwriting on the current page',
        run: function (result, btns) { runRecognize(result, btns); } },
      { id: 'summarize', label: 'Summarize',
        title: 'Summarize the picked scope',
        run: function (result, btns) { runSummarize(result, btns); } },
      { id: 'ask', label: 'Ask a question', chat: true,
        title: 'Chat about the picked scope',
        run: function (result, btns, chat) { return runChat(result, btns, chat); } },
      { id: 'flashcards', label: 'Flashcards & quiz',
        title: 'Flashcards and a quiz from the picked scope',
        run: function (result, btns) { runFlashcards(result, btns); } },
      { id: 'mindmap', label: 'Mind map',
        title: 'Turn the picked scope into a visual mind map',
        run: function (result, btns) { runMindMap(result, btns); } },
      { id: 'advisor', label: 'Study advisor', chat: true,
        title: 'Revision plan from your notes, exam dates and flashcards',
        run: function (result, btns, chat) { return runAdvisor(result, btns, chat); } },
    ];
    function toolDef(id) {
      var found = null;
      TOOLS.forEach(function (def) { if (def.id === id) found = def; });
      return found;
    }

    var configured = null; // null = still checking
    var activeTool = null;
    var containers = {}; // tool id -> result element in the bottom area
    var toolBtns = [];
    var chatStarted = {}; // chat tool id -> chat log is built
    var chatScopeBuilt = {}; // chat tool id -> scope key its log was built for
    var sendHandlers = {}; // chat tool id -> send()
    var drafts = {}; // chat tool id -> half-typed question

    /* ---- the one tool row ---- */
    var toolGrid = el('div', 'ai-tools');
    toolGrid.setAttribute('role', 'group');
    toolGrid.setAttribute('aria-label', 'AI tools');
    modal.body.appendChild(toolGrid);
    TOOLS.forEach(function (def) {
      var btn = el('button', 'ai-tool', def.label);
      btn.type = 'button';
      btn.title = def.title;
      btn.dataset.aiTool = def.id;
      btn.setAttribute('aria-pressed', 'false');
      btn.onclick = function () { if (!busy) selectTool(def.id, true); };
      toolGrid.appendChild(btn);
      toolBtns.push(btn);
    });

    /* ---- the one scope row ---- */
    var pageCount = Array.isArray(nb.pages) ? nb.pages.length : 1;
    if (rangeFrom == null) rangeFrom = 1;
    if (rangeTo == null) rangeTo = pageCount;
    var scopeRow = el('div', 'row-gap ai-scope');
    scopeRow.appendChild(el('b', 'ai-scope-label', 'Use:'));
    var scopeBtns = {};
    [['page', 'This page'], ['notebook', 'Whole notebook'],
     ['range', 'Page range']].forEach(function (pair) {
      var btn = el('button', 'choice', pair[1]);
      btn.type = 'button';
      btn.dataset.aiScope = pair[0];
      btn.setAttribute('aria-pressed', 'false');
      btn.onclick = function () { scope = pair[0]; paintScope(); refreshChatForScope(); };
      scopeBtns[pair[0]] = btn;
      scopeRow.appendChild(btn);
    });
    function rangeInput(label) {
      var input = el('input', 'ai-range-input');
      input.type = 'number';
      input.min = '1';
      input.max = String(Math.max(1, pageCount));
      input.step = '1';
      input.setAttribute('aria-label', label);
      /* Typing a page number is picking the range. */
      input.addEventListener('focus', function () {
        if (scope !== 'range') { scope = 'range'; paintScope(); refreshChatForScope(); }
      });
      return input;
    }
    var fromInput = rangeInput('First page of the range');
    var toInput = rangeInput('Last page of the range');
    function syncRangeInputs() {
      var range = normalizedRange(nb);
      rangeFrom = range[0]; rangeTo = range[1];
      fromInput.value = String(range[0]);
      toInput.value = String(range[1]);
    }
    fromInput.addEventListener('input', function () {
      var v = Math.floor(Number(fromInput.value));
      if (isFinite(v) && v >= 1) { rangeFrom = v; paintScopeHint(); refreshChatForScope(); }
    });
    toInput.addEventListener('input', function () {
      var v = Math.floor(Number(toInput.value));
      if (isFinite(v) && v >= 1) { rangeTo = v; paintScopeHint(); refreshChatForScope(); }
    });
    fromInput.addEventListener('change', function () { syncRangeInputs(); paintScope(); refreshChatForScope(); });
    toInput.addEventListener('change', function () { syncRangeInputs(); paintScope(); refreshChatForScope(); });
    syncRangeInputs();
    scopeRow.appendChild(el('span', 'ai-range-word', 'From'));
    scopeRow.appendChild(fromInput);
    scopeRow.appendChild(el('span', 'ai-range-word', 'to'));
    scopeRow.appendChild(toInput);
    modal.body.appendChild(scopeRow);
    var scopeHint = el('p', 'muted small ai-scope-hint');
    modal.body.appendChild(scopeHint);
    panelScopeControls = Object.keys(scopeBtns).map(function (id) {
      return scopeBtns[id];
    }).concat([fromInput, toInput]);

    /* ---- the one bottom area + shared chat input ---- */
    modal.body.appendChild(el('div', 'ai-divider'));
    var bottom = el('div', 'ai-bottom');
    bottom.setAttribute('aria-live', 'polite');
    TOOLS.forEach(function (def) {
      var box = el('div', 'ai-tool-result hidden');
      box.dataset.aiResult = def.id;
      containers[def.id] = box;
      bottom.appendChild(box);
    });
    containers.recognize.appendChild(el('p', 'muted',
      'Press Recognize handwriting to transcribe the current page. ' +
      'The recognized text is saved with the page, so the other tools can use it.'));
    modal.body.appendChild(bottom);

    var chatForm = el('div', 'ai-chat-form');
    var chatInput = el('input', 'ai-chat-input');
    chatInput.type = 'text';
    chatInput.setAttribute('aria-label', 'Ask the AI');
    var sendBtn = el('button', 'pill-btn solid ai-send', 'Send');
    sendBtn.type = 'button';
    chatForm.append(chatInput, sendBtn);
    modal.body.appendChild(chatForm);
    var chat = {
      input: chatInput, sendBtn: sendBtn,
      register: function (id, send) { sendHandlers[id] = send; },
    };
    function dispatchSend() {
      /* Only a chat that actually started for the current scope may
         send: a failed ensureChat (no text in the new scope) must
         never fire the previous scope's closure into its detached
         log and swallow the question. */
      var send = chatStarted[activeTool] ? sendHandlers[activeTool] : null;
      if (send && !busy) send();
    }
    sendBtn.onclick = dispatchSend;
    chatInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') dispatchSend();
    });

    var close = el('button', 'pill-btn', 'Close');
    close.onclick = deps.closeModal;
    modal.actions.appendChild(close);

    function paintScopeHint() {
      var def = toolDef(activeTool);
      if (!def) { scopeHint.textContent = ''; return; }
      if (def.id === 'recognize') {
        scopeHint.textContent = 'Recognize always uses the current page.';
      } else if (def.chat) {
        scopeHint.textContent = scope === 'notebook'
          ? 'This chat uses the whole notebook.'
          : 'This chat uses ' + scopeLabel(nb) + ' only.';
      } else {
        scopeHint.textContent = def.label + ' will use ' + scopeLabel(nb) + '.';
      }
      if (def.id === 'ask') {
        chatInput.placeholder = 'Ask about ' + chatScopeLabel(nb) + '\u2026';
      } else if (def.id === 'advisor') {
        chatInput.placeholder = 'Ask for a revision plan from ' +
          chatScopeLabel(nb) + ', or what to study next\u2026';
      } else {
        chatInput.placeholder = 'Pick Ask a question or Study advisor to chat\u2026';
      }
    }
    function paintScope() {
      Object.keys(scopeBtns).forEach(function (id) {
        scopeBtns[id].classList.toggle('selected', scope === id);
        scopeBtns[id].setAttribute('aria-pressed', scope === id ? 'true' : 'false');
      });
      fromInput.classList.toggle('active', scope === 'range');
      toInput.classList.toggle('active', scope === 'range');
      paintScopeHint();
    }
    function paintChatChrome() {
      var def = toolDef(activeTool);
      /* A chat tool whose log could not start for the picked scope
         (no text there yet) keeps the shared input + Send disabled,
         so a typed question stays put instead of being sent into
         the previous scope's detached log. */
      var chatOn = !!(def && def.chat && configured !== false &&
        chatStarted[def.id]);
      chatInput.disabled = !chatOn;
      sendBtn.disabled = !chatOn;
    }
    function showSetup(box) {
      if (box.dataset.aiSetup === '1' || box.firstChild) return;
      box.dataset.aiSetup = '1';
      box.appendChild(el('p', 'muted',
        'Once Mie has set AI up on this computer, this tool works right away ' +
        '\u2014 you don\u2019t need to enter anything yourself. ' +
        'You can also add an API key in Settings > AI.'));
    }

    /* Build a chat log for the current scope, or rebuild it when the
       scope changed since it was built (greeting + bubbles then match
       the picked scope; each scope keeps its own history partition,
       so switching back restores that conversation). A chat that
       could not start (no text in this scope yet) retries on the
       next pick or scope change, so recognizing a page unblocks it
       without reopening the panel. */
    function ensureChat(def) {
      if (chatStarted[def.id] && chatScopeBuilt[def.id] === chatScopeKey(nb)) return;
      chatStarted[def.id] = !!def.run(containers[def.id], toolBtns, chat);
      if (chatStarted[def.id]) {
        chatScopeBuilt[def.id] = chatScopeKey(nb);
      } else {
        /* The new scope has no text to chat about: drop the previous
           scope's send handler so Send/Enter cannot fire its stale
           closure (paintChatChrome disables the chrome to match). */
        delete sendHandlers[def.id];
        delete chatScopeBuilt[def.id];
      }
    }
    function refreshChatForScope() {
      var def = toolDef(activeTool);
      if (!def || !def.chat || busy) return;
      ensureChat(def);
      paintChatChrome();
    }

    function selectTool(id, run) {
      var def = toolDef(id);
      if (!def) return;
      var prev = toolDef(activeTool);
      if (prev && prev.chat) drafts[prev.id] = chatInput.value;
      activeTool = id;
      toolBtns.forEach(function (btn) {
        var active = btn.dataset.aiTool === id;
        btn.classList.toggle('selected', active);
        btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      });
      TOOLS.forEach(function (d) {
        containers[d.id].classList.toggle('hidden', d.id !== id);
      });
      if (def.chat) chatInput.value = drafts[id] || '';
      paintScope();
      paintChatChrome();
      if (def.chat) {
        /* Switching away and back within one scope keeps the log;
           a scope change since it was built rebuilds it (see
           ensureChat), so the visible chat always matches the hint. */
        ensureChat(def);
        paintChatChrome();
        if (chatStarted[id] && configured !== false) chatInput.focus();
      } else if (run) {
        if (configured === false) showSetup(containers[id]);
        else def.run(containers[id], toolBtns);
      }
    }

    panelCtx = {
      selectTool: function (id) { selectTool(id, false); },
      resultOf: function (id) { return containers[id]; },
      isConfigured: function () { return configured; },
    };
    paintScope();
    /* Open on the chat when there is text to chat about (the demo
       state); on a handwriting-only notebook open on Recognize
       instead of a "no text yet" prompt. Nothing is sent either way. */
    deps.syncCurrentPage();
    selectTool(collectChatText(nb) ? 'ask' : 'recognize', false);

    try {
      var status = await callAi('status');
      if (status && status.configured) {
        configured = true;
        /* Model name up front, so it is always clear which model
           will answer. */
        banner.textContent = 'Model: ' + (status.model || 'flash') +
          ' (' + (status.providerLabel || 'Gemini') + ') \u2014 AI is ready';
        banner.classList.add('ai-banner-ok', 'ai-banner-model');
      } else {
        configured = false;
        banner.textContent = 'AI isn\u2019t set up yet \u2014 ask Mie to set it up for you, or add an API key in Settings > AI';
        banner.classList.add('ai-banner-warn');
      }
    } catch (err) {
      configured = false;
      banner.textContent = (err.message || String(err));
      banner.classList.add('ai-banner-warn');
    }
    paintChatChrome();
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
     'Nothing is sent in the background, the key stays on this computer, and it is left out of library backups.'));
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
     'Stored only on this computer. Leave blank to keep the saved key. Local endpoints (Ollama / LM Studio) usually need no key.');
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
        ? 'Anthropic API key from console.anthropic.com (starts with sk-ant-). Stored only on this computer; leave blank to keep the saved key.'
        : 'Stored only on this computer. Leave blank to keep the saved key. Local endpoints (Ollama / LM Studio) usually need no key.';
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
        statusLine.textContent = ' Found an ai-config.json on this computer but could not read a key from it — ask Mie to check it, or paste a key below.';
      } else if (status.configProblem === 'no-key') {
        statusLine.textContent = ' Found AI settings on this computer but no API key in them — ask Mie to set it up, or paste a key below.';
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
       ' API key from this computer? AI tools will stop working until a key is added again.')) return;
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
    flashcardKnownCount: flashcardKnownCount,
    flashcardDueCount: flashcardDueCount,
    flashcardNextDueAt: flashcardNextDueAt,
    flashcardDueSummary: function (now) {
      var sets = listFlashcardSets();
      var due = 0, total = 0, nextDueAt = null;
      sets.forEach(function (set) {
        due += flashcardDueCount(set, now);
        total += set.cards.length;
        var next = flashcardNextDueAt(set, now);
        if (next != null && (nextDueAt == null || next < nextDueAt)) {
          nextDueAt = next;
        }
      });
      return { due: due, total: total, nextDueAt: nextDueAt, sets: sets.length };
    },
    setFlashcardCardKnown: setFlashcardCardKnown,
    resetFlashcardKnown: resetFlashcardKnown,
    addFlashcardCard: addFlashcardCard,
    updateFlashcardCard: updateFlashcardCard,
    deleteFlashcardCard: deleteFlashcardCard,
    listFlashcardFolders: listFlashcardFolders,
    createFlashcardFolder: createFlashcardFolder,
    renameFlashcardFolder: renameFlashcardFolder,
    deleteFlashcardFolder: deleteFlashcardFolder,
    flashcardSetsInFolder: flashcardSetsInFolder,
    parseFlashcardTemplate: parseFlashcardTemplate,
    addManualFlashcardSet: addManualFlashcardSet,
    loadFlashcardDraft: loadFlashcardDraft,
    saveFlashcardDraft: saveFlashcardDraft,
    clearFlashcardDraft: clearFlashcardDraft,
    renderSettingsSection: renderSettingsSection,
    _internals: {
      collectPageText: collectPageText,
      collectNotebookText: collectNotebookText,
      normalizeFlashcardSet: normalizeFlashcardSet,
      parseFlashcardSets: parseFlashcardSets,
      normalizeFlashcardFolder: normalizeFlashcardFolder,
      parseFlashcardFolders: parseFlashcardFolders,
      normalizeFlashcardColor: normalizeFlashcardColor,
      flashcardSetMeta: flashcardSetMeta,
      flashcardCardFields: flashcardCardFields,
      normalizeCardSrs: normalizeCardSrs,
      scheduleCardSrs: scheduleCardSrs,
      isCardDue: isCardDue,
      dueLabelFor: dueLabelFor,
      flashcardSpeechText: flashcardSpeechText,
      detectSpeechLang: detectSpeechLang,
      pickSpeechVoice: pickSpeechVoice,
      speakFlashcardTerm: speakFlashcardTerm,
      buildFlashcardExport: buildFlashcardExport,
      flashcardExportFilename: flashcardExportFilename,
      FLASHCARD_CARD_CAP: FLASHCARD_CARD_CAP,
      FLASHCARD_STORAGE_KEY: FLASHCARD_STORAGE_KEY,
      layoutMindMap: layoutMindMap,
      renderMindMap: renderMindMap,
      buildAdvisorContext: buildAdvisorContext,
      summarizeFlashcards: summarizeFlashcards,
      advisorContextSummary: advisorContextSummary,
      ADVISOR_SUGGESTIONS: ADVISOR_SUGGESTIONS,
      FLASHCARD_FOLDER_STORAGE_KEY: FLASHCARD_FOLDER_STORAGE_KEY,
      FLASHCARD_SET_CAP: FLASHCARD_SET_CAP,
      FLASHCARD_FOLDER_SET_CAP: FLASHCARD_FOLDER_SET_CAP,
      FLASHCARD_COLORS: FLASHCARD_COLORS,
    },
  };
})();
