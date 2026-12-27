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
        kind: 'blank',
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
          kind: 'blank', question: String(c.front), choices: [], answerIndex: -1,
          expected: String(c.back || ''), explanation: '',
        };
      });
  }
  function questionsFromQuiz(quiz) {
    return (Array.isArray(quiz) ? quiz : [])
      .filter(function (q) { return q && cleanText(q.question) && Array.isArray(q.choices) && q.choices.length >= 2; })
      .map(function (q) {
        return {
          kind: 'choice', question: String(q.question),
          choices: q.choices.map(String),
          answerIndex: Number.isInteger(q.answerIndex) ? q.answerIndex : -1,
          expected: '', explanation: String(q.explanation || ''),
        };
      });
  }
  /* answers[i]: choice index (number) for 'choice', text for 'blank'.
     selfMarks[i]: true/false for blank questions during review.
     Blank questions only count correct once self-marked right. */
  function scoreExam(questions, answers, selfMarks) {
    var qs = Array.isArray(questions) ? questions : [];
    var review = qs.map(function (q, i) {
      var answer = answers ? answers[i] : null;
      var correct = false;
      if (q.kind === 'choice') correct = answer === q.answerIndex;
      else correct = !!(selfMarks && selfMarks[i] === true);
      var answered = q.kind === 'choice'
        ? (typeof answer === 'number' && answer >= 0)
        : !!cleanText(answer);
      return {
        index: i, question: q.question, kind: q.kind, choices: q.choices || [],
        answerIndex: q.answerIndex, answer: answer == null ? null : answer,
        expected: q.expected || '', explanation: q.explanation || '',
        answered: answered, correct: correct,
      };
    });
    var correctCount = review.filter(function (r) { return r.correct; }).length;
    return {
      correct: correctCount, total: qs.length,
      percent: qs.length ? Math.round((correctCount / qs.length) * 100) : 0,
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
    scoreExam: scoreExam, formatClock: formatClock,
    parseQuizSetText: parseQuizSetText,
    timeToMinutes: timeToMinutes, minutesToTime: minutesToTime, movedBlock: movedBlock,
    snapMinutes: snapMinutes, resizedBlock: resizedBlock,
    blockGeometry: blockGeometry, timetableLanes: timetableLanes,
    TT_SNAP_MIN: TT_SNAP_MIN, TT_MIN_DURATION: TT_MIN_DURATION,
  };
})();
