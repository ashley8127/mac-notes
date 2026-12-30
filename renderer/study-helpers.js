/* CozyInk study helpers (renderer, pure logic — no DOM, no IPC).
   Shared by app.js (goals / mock exam / auto TOC / timetable) and the
   QA harness, which loads this file in a vm and exercises it directly.
   Exposes window.MacNotesStudyHelpers. */
(function () {
  'use strict';

  var DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

  function cleanText(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
  function firstLine(s) {
    var lines = String(s == null ? '' : s).split('\n');
    for (var i = 0; i < lines.length; i++) {
      var t = cleanText(lines[i].replace(/^#{1,4}\s+/, ''));
      if (t) return t;
    }
    return '';
  }
  function truncate(s, n) {
    s = cleanText(s);
    return s.length > n ? s.slice(0, n - 1).trim() + '…' : s;
  }

  /* ---------------- semester goals ---------------- */
  function goalPercent(goal) {
    var target = Number(goal && goal.target);
    var progress = Number(goal && goal.progress);
    if (!isFinite(target) || target <= 0 || !isFinite(progress)) return 0;
    return Math.max(0, Math.min(100, Math.round((progress / target) * 100)));
  }
  function goalAchieved(goal) {
    var target = Number(goal && goal.target);
    var progress = Number(goal && goal.progress);
    return isFinite(target) && target > 0 && isFinite(progress) && progress >= target;
  }
  /* Firework burst particles. rand is injectable so the harness can be
     deterministic; the app passes Math.random. */
  function fireworkParticles(cx, cy, count, rand) {
    rand = typeof rand === 'function' ? rand : Math.random;
    var colors = ['#C65D7B', '#EFA8BE', '#E9C46A', '#2F9E44', '#1971C2', '#7048E8', '#F08C00'];
    var out = [];
    var n = Math.max(1, Math.min(240, Math.round(Number(count) || 90)));
    for (var i = 0; i < n; i++) {
      var angle = rand() * Math.PI * 2;
      var speed = 1.6 + rand() * 5.2;
      out.push({
        x: cx, y: cy,
        vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 1.4,
        life: 1, decay: 0.008 + rand() * 0.014,
        size: 2 + rand() * 3, color: colors[i % colors.length],
      });
    }
    return out;
  }

  /* ---------------- auto table of contents ----------------
     Entries come from, per page (in page order):
       - page.title                       -> level 1, source 'title'
       - markdown headings in text boxes / recognized text (page.aiText)
       - large text boxes (fontSize >= 22 -> level 1, >= 19 -> level 2)
       - the first short text box on the page as its heading
     A page with none of those still gets a "Page N" fallback entry so
     every page is reachable from the panel. Consecutive duplicates on
     the same page are collapsed. */
  function buildToc(pages) {
    var entries = [];
    (Array.isArray(pages) ? pages : []).forEach(function (page, pageIdx) {
      var before = entries.length;
      function push(text, level, source) {
        text = truncate(text, 90);
        if (!text) return;
        var last = entries[entries.length - 1];
        if (last && last.pageIdx === pageIdx && last.text.toLowerCase() === text.toLowerCase()) return;
        entries.push({
          text: text, level: level === 2 ? 2 : 1, source: source,
          pageIdx: pageIdx, pageId: (page && page.id) || null, pageNumber: pageIdx + 1,
        });
      }
      if (page && cleanText(page.title)) push(page.title, 1, 'title');
      var texts = (page && Array.isArray(page.texts) ? page.texts.slice() : [])
        .sort(function (a, b) { return (Number(a.y) || 0) - (Number(b.y) || 0) || (Number(a.x) || 0) - (Number(b.x) || 0); });
      var usedFirstBox = false;
      texts.forEach(function (t) {
        var raw = String((t && t.text) || '');
        var lines = raw.split('\n');
        var headingLines = lines.filter(function (l) { return /^#{1,4}\s+\S/.test(l.trim()); });
        if (headingLines.length) {
          headingLines.forEach(function (l) {
            var m = l.trim().match(/^(#{1,4})\s+(.*)$/);
            push(m[2], m[1].length <= 1 ? 1 : 2, 'heading');
          });
          usedFirstBox = true;
          return;
        }
        var size = Number(t && t.fontSize) || 0;
        if (size >= 19) { push(firstLine(raw), size >= 22 ? 1 : 2, 'heading'); usedFirstBox = true; return; }
        if (!usedFirstBox && entries.length === before) {
          var head = firstLine(raw);
          if (head && head.length <= 80) { push(head, 1, 'text'); usedFirstBox = true; }
        }
      });
      String((page && page.aiText) || '').split('\n').forEach(function (l) {
        var m = l.trim().match(/^(#{1,4})\s+(.*)$/);
        if (m) push(m[2], m[1].length <= 1 ? 1 : 2, 'heading');
      });
      if (entries.length === before) push('Page ' + (pageIdx + 1), 1, 'page');
    });
    return entries;
  }

  /* ---------------- mock exam questions + scoring ---------------- */
  function pageText(page) {
    var parts = [];
    ((page && page.texts) || []).forEach(function (t) {
      if (t && cleanText(t.text)) parts.push(String(t.text).trim());
    });
    if (page && cleanText(page.aiText) && parts.join('\n').indexOf(cleanText(page.aiText)) < 0) {
      parts.push(String(page.aiText).trim());
    }
    return parts.join('\n\n');
  }
  /* Notebook -> blank-answer questions: one per page, prompted by the
     page's TOC heading, with the page text kept as the review answer. */
  function questionsFromNotebook(nb) {
    var pages = (nb && Array.isArray(nb.pages)) ? nb.pages : [];
    var toc = buildToc(pages);
    return pages.map(function (page, i) {
      var head = toc.filter(function (e) { return e.pageIdx === i; })[0];
      return {
        kind: 'blank', mode: 'written',
        question: 'Write what you remember about: ' + (head ? head.text : 'Page ' + (i + 1)),
        choices: [], answerIndex: -1,
        expected: truncate(pageText(page), 1200),
        explanation: '', pageIdx: i,
      };
    });
  }
  function questionsFromCards(cards) {
    return (Array.isArray(cards) ? cards : [])
      .filter(function (c) { return c && cleanText(c.front); })
      .map(function (c) {
        return {
          kind: 'blank', mode: 'written', question: String(c.front), choices: [], answerIndex: -1,
          expected: String(c.back || ''), explanation: '',
        };
      });
  }
  function questionsFromQuiz(quiz) {
    return (Array.isArray(quiz) ? quiz : [])
      .filter(function (q) { return q && cleanText(q.question) && Array.isArray(q.choices) && q.choices.length >= 2; })
      .map(function (q) {
        return {
          kind: 'choice', mode: 'multiple', question: String(q.question),
          choices: q.choices.map(String),
          answerIndex: Number.isInteger(q.answerIndex) ? q.answerIndex : -1,
          expected: '', explanation: String(q.explanation || ''),
        };
      });
  }
  /* ---------------- Quizlet-style mock test ----------------
     Modes: multiple / truefalse / matching / written / mixed.
     Direction: 'term-meaning' (prompt is the term/front) or
     'meaning-term' (prompt is the meaning/back). Distractors always
     come from other cards in the same set; a set too small for a
     mode falls back to Written for those cards instead of failing
     (one card can only be written; two cards give 2-option choice).
     Matching is one question holding up to 5 pairs, scored per pair.
     rand is injectable for deterministic tests. */
  var MOCK_MODES = ['multiple', 'truefalse', 'matching', 'written', 'mixed'];
  function shuffleCopy(arr, rand) {
    var out = (arr || []).slice();
    rand = typeof rand === 'function' ? rand : Math.random;
    for (var i = out.length - 1; i > 0; i--) {
      var j = Math.floor(rand() * (i + 1));
      var t = out[i]; out[i] = out[j]; out[j] = t;
    }
    return out;
  }
  function normalizeAnswerText(v) {
    return String(v == null ? '' : v).toLowerCase()
      .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\p{L}\p{N}]+/gu, ' ').trim().replace(/\s+/g, ' ');
  }
  function cardTermMeaning(card) {
    card = card || {};
    return {
      term: String(card.word || card.front || '').trim(),
      meaning: String(card.meaning || card.back || '').trim(),
    };
  }
  function writtenAnswerCorrect(answer, expected) {
    var got = normalizeAnswerText(answer);
    if (!got) return false;
    var full = String(expected || '');
    var candidates = [full, full.split('\n')[0]]
      .concat(full.split(/\s*[/;]\s*/));
    return candidates.some(function (c) {
      return normalizeAnswerText(c) === got;
    });
  }
  function buildMockTest(cards, opts) {
    opts = opts || {};
    var rand = typeof opts.rand === 'function' ? opts.rand : Math.random;
    var mode = MOCK_MODES.indexOf(opts.mode) >= 0 ? opts.mode : 'mixed';
    var reverse = opts.direction === 'meaning-term';
    var usable = (Array.isArray(cards) ? cards : []).map(function (c, i) {
      var tm = cardTermMeaning(c);
      return { cardIndex: i, prompt: reverse ? tm.meaning : tm.term,
        answer: reverse ? tm.term : tm.meaning };
    }).filter(function (c) { return cleanText(c.prompt) && cleanText(c.answer); });
    if (!usable.length) return [];
    var count = Math.floor(Number(opts.count));
    if (!isFinite(count) || count <= 0) count = usable.length;
    count = Math.min(count, usable.length);
    var selected = (opts.shuffle === false ? usable.slice()
      : shuffleCopy(usable, rand)).slice(0, count);
    function distractorsFor(card) {
      var seen = {};
      seen[normalizeAnswerText(card.answer)] = true;
      var pool = [];
      usable.forEach(function (other) {
        var key = normalizeAnswerText(other.answer);
        if (other.cardIndex === card.cardIndex || seen[key]) return;
        seen[key] = true;
        pool.push(other.answer);
      });
      return shuffleCopy(pool, rand);
    }
    function written(card) {
      return { kind: 'written', mode: 'written', question: card.prompt,
        choices: [], answerIndex: -1, expected: card.answer,
        explanation: '', cardIndex: card.cardIndex };
    }
    function multiple(card) {
      var wrong = distractorsFor(card).slice(0, 3);
      if (!wrong.length) return written(card);
      var choices = shuffleCopy([card.answer].concat(wrong), rand);
      return { kind: 'choice', mode: 'multiple', question: card.prompt,
        choices: choices, answerIndex: choices.indexOf(card.answer),
        expected: card.answer, explanation: '', cardIndex: card.cardIndex };
    }
    function trueFalse(card) {
      var wrong = distractorsFor(card);
      if (!wrong.length) return written(card);
      var isTrue = rand() < 0.5;
      var shown = isTrue ? card.answer : wrong[0];
      return { kind: 'choice', mode: 'truefalse',
        question: card.prompt + ' — ' + shown,
        choices: ['True', 'False'], answerIndex: isTrue ? 0 : 1,
        expected: card.answer,
        explanation: 'Correct pairing: ' + card.prompt + ' — ' + card.answer,
        cardIndex: card.cardIndex };
    }
    function matching(chunk) {
      if (chunk.length < 2) return written(chunk[0]);
      return { kind: 'matching', mode: 'matching',
        question: 'Match each prompt with its answer.',
        choices: shuffleCopy(chunk.map(function (c) { return c.answer; }), rand),
        answerIndex: -1, expected: '', explanation: '',
        pairs: chunk.map(function (c) {
          return { prompt: c.prompt, expected: c.answer, cardIndex: c.cardIndex };
        }) };
    }
    var questions = [];
    if (mode === 'matching') {
      for (var i = 0; i < selected.length; i += 5) {
        questions.push(matching(selected.slice(i, i + 5)));
      }
      return questions;
    }
    if (mode !== 'mixed') {
      var make = mode === 'multiple' ? multiple
        : mode === 'truefalse' ? trueFalse : written;
      return selected.map(make);
    }
    /* Mixed rotates through every mode; matching consumes a chunk
       of up to 4 cards (counted in the question count) so the total
       number of scored items still equals the chosen count. */
    var cycle = ['multiple', 'truefalse', 'written', 'matching'];
    var step = Math.floor(rand() * cycle.length);
    for (var k = 0; k < selected.length;) {
      var nextMode = cycle[step % cycle.length]; step++;
      if (nextMode === 'matching' && selected.length - k >= 2) {
        var size = Math.min(4, selected.length - k);
        if (selected.length - k - size === 1) size -= 1;
        questions.push(matching(selected.slice(k, k + size)));
        k += size;
      } else if (nextMode === 'multiple') { questions.push(multiple(selected[k])); k++; }
      else if (nextMode === 'truefalse') { questions.push(trueFalse(selected[k])); k++; }
      else { questions.push(written(selected[k])); k++; }
    }
    return questions;
  }
  /* Saved quiz questions (no cards): Multiple choice as authored,
     Written asks for the correct choice text, Mixed alternates.
     True/False and Matching need card pairs, so they fall back to
     the authored multiple-choice questions. */
  function buildMockTestFromQuiz(quiz, opts) {
    opts = opts || {};
    var rand = typeof opts.rand === 'function' ? opts.rand : Math.random;
    var all = questionsFromQuiz(quiz);
    var count = Math.floor(Number(opts.count));
    if (!isFinite(count) || count <= 0) count = all.length;
    var picked = (opts.shuffle === false ? all.slice()
      : shuffleCopy(all, rand)).slice(0, Math.min(count, all.length));
    return picked.map(function (q, i) {
      var writtenMode = opts.mode === 'written' ||
        (opts.mode === 'mixed' && i % 2 === 1);
      if (!writtenMode) return q;
      return { kind: 'written', mode: 'written', question: q.question,
        choices: [], answerIndex: -1,
        expected: q.choices[q.answerIndex] || '',
        explanation: q.explanation || '' };
    });
  }
  function examItemCount(questions) {
    return (Array.isArray(questions) ? questions : []).reduce(function (n, q) {
      return n + (q && q.kind === 'matching' && Array.isArray(q.pairs)
        ? q.pairs.length : 1);
    }, 0);
  }

  /* ---------------- spaced repetition (flashcard sets) ----------------
     Level 0 is new / still learning. Know advances the interval
     1 day -> 3 days -> 7 days -> stays 7 days; Still learning
     resets to level 0 and comes back in 1 day. Old cards with no
     schedule migrate: known cards are due in 7 days (level 3),
     still-learning cards are due now. */
  var SRS_INTERVAL_DAYS = [1, 3, 7];
  var DAY_MS = 24 * 60 * 60 * 1000;
  function normalizeSrs(raw, known, now) {
    var at = isFinite(Number(now)) ? Number(now) : Date.now();
    if (raw && isFinite(Number(raw.dueAt)) && Number(raw.dueAt) > 0) {
      var level = Math.max(0, Math.min(3, Math.floor(Number(raw.level)) || 0));
      return { level: level, dueAt: Number(raw.dueAt),
        intervalDays: Math.max(0, Math.floor(Number(raw.intervalDays)) || 0),
        lastReviewedAt: isFinite(Number(raw.lastReviewedAt)) &&
          Number(raw.lastReviewedAt) > 0 ? Number(raw.lastReviewedAt) : null };
    }
    return known === true
      ? { level: 3, dueAt: at + 7 * DAY_MS, intervalDays: 7, lastReviewedAt: null }
      : { level: 0, dueAt: at, intervalDays: 0, lastReviewedAt: null };
  }
  function scheduleSrs(card, known, now) {
    var at = isFinite(Number(now)) ? Number(now) : Date.now();
    var current = normalizeSrs(card && card.srs, card && card.known, at);
    if (!known) {
      return { level: 0, dueAt: at + DAY_MS, intervalDays: 1, lastReviewedAt: at };
    }
    var interval = SRS_INTERVAL_DAYS[Math.min(current.level, 2)];
    return { level: Math.min(current.level + 1, 3),
      dueAt: at + interval * DAY_MS, intervalDays: interval, lastReviewedAt: at };
  }
  function isCardDue(card, now) {
    var at = isFinite(Number(now)) ? Number(now) : Date.now();
    return normalizeSrs(card && card.srs, card && card.known, at).dueAt <= at;
  }
  function dueCards(cards, now) {
    var at = isFinite(Number(now)) ? Number(now) : Date.now();
    return (Array.isArray(cards) ? cards : [])
      .map(function (card, i) { return { card: card, index: i }; })
      .filter(function (x) { return isCardDue(x.card, at); })
      .sort(function (a, b) {
        return normalizeSrs(a.card.srs, a.card.known, at).dueAt -
          normalizeSrs(b.card.srs, b.card.known, at).dueAt;
      });
  }
  function flashcardDueSummary(sets, now) {
    var at = isFinite(Number(now)) ? Number(now) : Date.now();
    var due = 0, total = 0, nextDueAt = null;
    (Array.isArray(sets) ? sets : []).forEach(function (set) {
      ((set && set.cards) || []).forEach(function (card) {
        total++;
        var dueAt = normalizeSrs(card && card.srs, card && card.known, at).dueAt;
        if (dueAt <= at) due++;
        else if (nextDueAt == null || dueAt < nextDueAt) nextDueAt = dueAt;
      });
    });
    return { due: due, total: total, nextDueAt: nextDueAt };
  }

  /* answers[i]: choice index for 'choice', text for 'written'/'blank',
     array of choice indexes (one per pair) for 'matching'.
     selfMarks[i]: true/false override for written/blank in review;
     blank questions only count correct once self-marked right,
     written questions auto-grade (case/punctuation-insensitive)
     unless the owner overrides the mark. Matching scores per pair,
     so total can exceed questions.length. */
  function scoreExam(questions, answers, selfMarks) {
    var qs = Array.isArray(questions) ? questions : [];
    var review = [];
    qs.forEach(function (q, i) {
      var answer = answers ? answers[i] : null;
      if (q.kind === 'matching' && Array.isArray(q.pairs)) {
        q.pairs.forEach(function (pair, j) {
          var picked = Array.isArray(answer) ? answer[j] : null;
          var pickedText = typeof picked === 'number' && q.choices[picked] != null
            ? q.choices[picked] : null;
          review.push({
            index: i, subIndex: j, question: pair.prompt,
            kind: 'matching', mode: 'matching', choices: q.choices || [],
            answerIndex: -1, answer: pickedText,
            expected: pair.expected || '', explanation: '',
            answered: pickedText != null,
            correct: pickedText != null &&
              normalizeAnswerText(pickedText) === normalizeAnswerText(pair.expected),
          });
        });
        return;
      }
      var correct = false;
      if (q.kind === 'choice') correct = answer === q.answerIndex;
      else if (q.kind === 'written') {
        correct = selfMarks && typeof selfMarks[i] === 'boolean'
          ? selfMarks[i] : writtenAnswerCorrect(answer, q.expected);
      } else correct = !!(selfMarks && selfMarks[i] === true);
      var answered = q.kind === 'choice'
        ? (typeof answer === 'number' && answer >= 0)
        : !!cleanText(answer);
      review.push({
        index: i, question: q.question, kind: q.kind,
        mode: q.mode || (q.kind === 'choice' ? 'multiple' : 'written'),
        choices: q.choices || [],
        answerIndex: q.answerIndex, answer: answer == null ? null : answer,
        expected: q.expected || '', explanation: q.explanation || '',
        answered: answered, correct: correct,
      });
    });
    var correctCount = review.filter(function (r) { return r.correct; }).length;
    return {
      correct: correctCount, total: review.length,
      percent: review.length ? Math.round((correctCount / review.length) * 100) : 0,
      answered: review.filter(function (r) { return r.answered; }).length,
      review: review,
    };
  }
  function formatClock(totalSeconds) {
    var s = Math.max(0, Math.round(Number(totalSeconds) || 0));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    function pad(n) { return String(n).padStart(2, '0'); }
    return h > 0 ? h + ':' + pad(m) + ':' + pad(sec) : pad(m) + ':' + pad(sec);
  }
  /* Manual quiz-set format, one block per question:
       Q: What is 2 + 2?
       A) 3
       B) 4
       Answer: B
       Why: basic addition
     Flashcards:  Front :: Back   (one per line) */
  function parseQuizSetText(text) {
    var cards = [], quiz = [], current = null;
    function flush() {
      if (current && current.question && current.choices.length >= 2 && current.answerIndex >= 0) quiz.push(current);
      current = null;
    }
    String(text || '').split('\n').forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;
      var m;
      if ((m = line.match(/^Q[:.]\s*(.+)$/i))) {
        flush();
        current = { question: m[1], choices: [], answerIndex: -1, explanation: '' };
      } else if (current && (m = line.match(/^([A-F])[).]\s*(.+)$/i))) {
        current.choices.push(m[2]);
      } else if (current && (m = line.match(/^Answer[:.]\s*([A-F])\b/i))) {
        current.answerIndex = m[1].toUpperCase().charCodeAt(0) - 65;
      } else if (current && (m = line.match(/^Why[:.]\s*(.+)$/i))) {
        current.explanation = m[1];
      } else if (line.indexOf('::') > 0) {
        flush();
        var parts = line.split('::');
        var front = cleanText(parts[0]), back = cleanText(parts.slice(1).join('::'));
        if (front) cards.push({ front: front, back: back });
      } else if (current) {
        current.question += ' ' + line;
      }
    });
    flush();
    return { cards: cards, quiz: quiz };
  }

  /* ---------------- weekly timetable ---------------- */
  function timeToMinutes(t) {
    var m = String(t || '').match(/^([01]\d|2[0-3]):([0-5]\d)$/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }
  function minutesToTime(mins) {
    var m = Math.max(0, Math.min(23 * 60 + 59, Math.round(Number(mins) || 0)));
    return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  }
  /* Drag/resize snap to 5 minutes so class times like 09:35 survive a
     move; a block is never shorter than 15 minutes. */
  var TT_SNAP_MIN = 5;
  var TT_MIN_DURATION = 15;
  function snapMinutes(mins, step) {
    var s = step || TT_SNAP_MIN;
    return Math.round((Number(mins) || 0) / s) * s;
  }
  /* Move a block to a new day/start, keeping its duration (drag-drop).
     The start is clamped so the whole block stays inside the day. */
  function movedBlock(block, day, start) {
    var dur = Math.max(TT_MIN_DURATION, (timeToMinutes(block && block.end) || 0) - (timeToMinutes(block && block.start) || 0) || 60);
    var startMins = timeToMinutes(start);
    if (startMins == null) startMins = 9 * 60;
    startMins = Math.max(0, Math.min(23 * 60 + 59 - dur, startMins));
    return { day: day, start: minutesToTime(startMins), end: minutesToTime(startMins + dur) };
  }
  /* Resize by dragging the bottom edge: only the end time changes,
     snapped, at least TT_MIN_DURATION after the start, inside the day. */
  function resizedBlock(block, endMins) {
    var startMins = timeToMinutes(block && block.start);
    if (startMins == null) startMins = 9 * 60;
    var end = snapMinutes(endMins);
    end = Math.max(startMins + TT_MIN_DURATION, Math.min(23 * 60 + 59, end));
    return { end: minutesToTime(end) };
  }
  /* Proportional calendar geometry: top/height in px for a block on a
     timeline that starts at rangeStartMins, pxPerHour tall per hour.
     Height is exactly duration-proportional (the UI may floor it so a
     very short block's label stays readable). */
  function blockGeometry(block, rangeStartMins, pxPerHour) {
    var startMins = timeToMinutes(block && block.start);
    var endMins = timeToMinutes(block && block.end);
    if (startMins == null) startMins = 9 * 60;
    if (endMins == null || endMins <= startMins) endMins = startMins + 60;
    var pxPerMin = (Number(pxPerHour) || 60) / 60;
    return {
      top: (startMins - (Number(rangeStartMins) || 0)) * pxPerMin,
      height: (endMins - startMins) * pxPerMin,
      duration: endMins - startMins,
    };
  }
  /* Side-by-side lanes for overlapping blocks on ONE day, like a real
     calendar: returns {blockId: {lane, lanes}} so the UI can split the
     column width. Non-overlapping blocks get the full width. */
  function timetableLanes(dayBlocks) {
    var items = (dayBlocks || []).map(function (b) {
      var s = timeToMinutes(b && b.start), e = timeToMinutes(b && b.end);
      return { id: b && b.id, start: s == null ? 9 * 60 : s, end: e == null ? (s == null ? 600 : s + 60) : e };
    }).sort(function (a, b) { return a.start - b.start || a.end - b.end; });
    var out = {};
    var cluster = [], clusterEnd = -1, laneEnds = [];
    function flush() {
      var lanes = Math.max(1, laneEnds.length);
      cluster.forEach(function (it) { out[it.id] = { lane: it.lane, lanes: lanes }; });
      cluster = []; clusterEnd = -1; laneEnds = [];
    }
    items.forEach(function (it) {
      if (cluster.length && it.start >= clusterEnd) flush();
      var lane = laneEnds.findIndex(function (end) { return end <= it.start; });
      if (lane < 0) { lane = laneEnds.length; laneEnds.push(it.end); }
      else laneEnds[lane] = it.end;
      it.lane = lane;
      cluster.push(it);
      clusterEnd = Math.max(clusterEnd, it.end);
    });
    if (cluster.length) flush();
    return out;
  }

  window.MacNotesStudyHelpers = {
    DAY_NAMES: DAY_NAMES,
    goalPercent: goalPercent, goalAchieved: goalAchieved,
    fireworkParticles: fireworkParticles,
    buildToc: buildToc,
    questionsFromNotebook: questionsFromNotebook,
    questionsFromCards: questionsFromCards,
    questionsFromQuiz: questionsFromQuiz,
    buildMockTest: buildMockTest, buildMockTestFromQuiz: buildMockTestFromQuiz,
    examItemCount: examItemCount, MOCK_MODES: MOCK_MODES,
    normalizeAnswerText: normalizeAnswerText,
    writtenAnswerCorrect: writtenAnswerCorrect,
    cardTermMeaning: cardTermMeaning,
    SRS_INTERVAL_DAYS: SRS_INTERVAL_DAYS, normalizeSrs: normalizeSrs,
    scheduleSrs: scheduleSrs, isCardDue: isCardDue, dueCards: dueCards,
    flashcardDueSummary: flashcardDueSummary,
    scoreExam: scoreExam, formatClock: formatClock,
    parseQuizSetText: parseQuizSetText,
    timeToMinutes: timeToMinutes, minutesToTime: minutesToTime, movedBlock: movedBlock,
    snapMinutes: snapMinutes, resizedBlock: resizedBlock,
    blockGeometry: blockGeometry, timetableLanes: timetableLanes,
    TT_SNAP_MIN: TT_SNAP_MIN, TT_MIN_DURATION: TT_MIN_DURATION,
  };
})();
