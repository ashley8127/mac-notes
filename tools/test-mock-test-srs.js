/* CozyInk 1.7 Issues 1-2: Quizlet-style mock test + spaced repetition.
   Pure helpers (renderer/study-helpers.js), flashcard-set storage
   (renderer/ai.js) and attempt persistence (main/organizer.js).
   Run: node tools/test-mock-test-srs.js */
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log('ok - ' + name);
}
function eq(actual, expected, msg) {
  // VM-realm arrays fail deepStrictEqual prototype checks.
  assert.strictEqual(JSON.stringify(actual), JSON.stringify(expected), msg);
}
function seededRand(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/* ---- load study-helpers + ai.js in one sandbox (app load order) ---- */
const store = new Map();
const sandbox = {
  console, setTimeout, clearTimeout,
  localStorage: {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
  },
};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, 'renderer/study-helpers.js'), 'utf8'),
  sandbox, { filename: 'renderer/study-helpers.js' });
vm.runInContext(fs.readFileSync(path.join(root, 'renderer/ai.js'), 'utf8'),
  sandbox, { filename: 'renderer/ai.js' });
const S = sandbox.window.MacNotesStudyHelpers;
const ai = sandbox.window.MacNotesAI;
assert(S && ai, 'helpers + ai loaded');

const cards = Array.from({ length: 12 }, (_, i) => ({
  front: 'term' + i, back: 'meaning' + i,
}));
const DAY = 24 * 60 * 60 * 1000;

/* ---------------- mock test modes ---------------- */

check('multiple choice: count, distractors from other cards, correct answer', () => {
  const qs = S.buildMockTest(cards, { mode: 'multiple', count: 5, rand: seededRand(7) });
  assert.strictEqual(qs.length, 5);
  qs.forEach((q) => {
    assert.strictEqual(q.kind, 'choice');
    assert.strictEqual(q.mode, 'multiple');
    assert.strictEqual(q.choices.length, 4);
    assert.strictEqual(new Set(q.choices).size, 4, 'choices distinct');
    assert.strictEqual(q.choices[q.answerIndex], q.expected);
    assert.ok(cards.some((c) => c.front === q.question && c.back === q.expected));
    q.choices.forEach((choice) => {
      assert.ok(cards.some((c) => c.back === choice), 'distractor from set: ' + choice);
    });
  });
  const scored = S.scoreExam(qs, qs.map((q) => q.answerIndex), []);
  assert.strictEqual(scored.correct, 5);
  assert.strictEqual(scored.percent, 100);
});

check('reverse direction: meaning prompt, term answer', () => {
  const qs = S.buildMockTest(cards, {
    mode: 'multiple', count: 4, direction: 'meaning-term', rand: seededRand(3),
  });
  qs.forEach((q) => {
    assert.ok(/^meaning\d+$/.test(q.question), q.question);
    assert.ok(/^term\d+$/.test(q.expected), q.expected);
  });
  const written = S.buildMockTest(cards, {
    mode: 'written', count: 2, direction: 'meaning-term', shuffle: false,
  });
  assert.strictEqual(written[0].question, 'meaning0');
  assert.strictEqual(written[0].expected, 'term0');
});

check('vocabulary cards use word/meaning, not pronunciation/example', () => {
  const vocab = [
    { word: 'apple', pronunciation: '/AP-uhl/', meaning: 'a fruit', example: 'She eats one.' },
    { word: 'mouse', pronunciation: '', meaning: 'a pointer device', example: '' },
  ];
  const qs = S.buildMockTest(vocab, { mode: 'written', count: 2, shuffle: false });
  assert.strictEqual(qs[0].question, 'apple');
  assert.strictEqual(qs[0].expected, 'a fruit');
});

check('true/false: true and false pairings, correct answer kept for review', () => {
  const qs = S.buildMockTest(cards, { mode: 'truefalse', count: 12, rand: seededRand(11) });
  assert.strictEqual(qs.length, 12);
  qs.forEach((q) => {
    eq(q.choices, ['True', 'False']);
    const card = cards.find((c) => c.front === q.question.split(' — ')[0]);
    assert.strictEqual(q.expected, card.back);
    const shown = q.question.split(' — ')[1];
    assert.strictEqual(q.answerIndex === 0, shown === card.back);
  });
  assert.ok(qs.some((q) => q.answerIndex === 0), 'some true');
  assert.ok(qs.some((q) => q.answerIndex === 1), 'some false');
});

check('matching: groups of up to 5 pairs, scored per pair', () => {
  const qs = S.buildMockTest(cards, { mode: 'matching', count: 12, rand: seededRand(5) });
  eq(qs.map((q) => q.pairs.length), [5, 5, 2]);
  assert.strictEqual(S.examItemCount(qs), 12);
  qs.forEach((q) => {
    eq(
      q.choices.slice().sort(), q.pairs.map((p) => p.expected).sort());
  });
  // Answer the first group perfectly, leave the rest blank.
  const answers = qs.map((q, qi) => q.pairs.map((pair) =>
    qi === 0 ? q.choices.indexOf(pair.expected) : null));
  const scored = S.scoreExam(qs, answers, []);
  assert.strictEqual(scored.total, 12);
  assert.strictEqual(scored.correct, 5);
  assert.strictEqual(scored.answered, 5);
  assert.strictEqual(scored.review[0].mode, 'matching');
  assert.strictEqual(scored.review[0].expected, qs[0].pairs[0].expected);
});

check('written: auto-graded case/punctuation-insensitively, self-mark overrides', () => {
  const qs = S.buildMockTest(
    [{ front: 'Capital of France?', back: 'Paris' },
     { front: 'Largest planet?', back: 'Jupiter' }],
    { mode: 'written', count: 2, shuffle: false });
  let scored = S.scoreExam(qs, ['  paris. ', 'Saturn'], [null, null]);
  assert.strictEqual(scored.correct, 1);
  assert.strictEqual(scored.review[1].expected, 'Jupiter');
  scored = S.scoreExam(qs, ['paris', 'Saturn'], [false, true]);
  assert.strictEqual(scored.correct, 1, 'override flips both');
  assert.ok(scored.review[1].correct && !scored.review[0].correct);
});

check('mixed: scored items equal chosen count, several modes appear', () => {
  const big = Array.from({ length: 30 }, (_, i) => ({
    front: 't' + i, back: 'm' + i,
  }));
  const qs = S.buildMockTest(big, { mode: 'mixed', count: 20, rand: seededRand(9) });
  assert.strictEqual(S.examItemCount(qs), 20);
  const modes = new Set(qs.map((q) => q.mode));
  assert.ok(modes.size >= 3, 'modes: ' + [...modes].join(','));
  const answers = qs.map((q) => {
    if (q.kind === 'choice') return q.answerIndex;
    if (q.kind === 'matching') {
      return q.pairs.map((pair) => q.choices.indexOf(pair.expected));
    }
    return q.expected;
  });
  assert.strictEqual(S.scoreExam(qs, answers, []).correct, 20);
});

check('small sets degrade gracefully', () => {
  const one = [{ front: 'only', back: 'card' }];
  ['multiple', 'truefalse', 'matching', 'written', 'mixed'].forEach((mode) => {
    const qs = S.buildMockTest(one, { mode, count: 5, rand: seededRand(1) });
    assert.strictEqual(qs.length, 1, mode);
    assert.strictEqual(qs[0].kind, 'written', mode + ' falls back to written');
  });
  const two = S.buildMockTest(cards.slice(0, 2),
    { mode: 'multiple', count: 2, rand: seededRand(2) });
  two.forEach((q) => assert.strictEqual(q.choices.length, 2));
  // Duplicate meanings never appear twice as options.
  const dup = S.buildMockTest(
    [{ front: 'a', back: 'same' }, { front: 'b', back: 'same' },
     { front: 'c', back: 'other' }],
    { mode: 'multiple', count: 3, shuffle: false, rand: seededRand(4) });
  dup.forEach((q) => assert.strictEqual(new Set(q.choices).size, q.choices.length));
  eq(S.buildMockTest([], { mode: 'mixed' }), []);
  eq(S.buildMockTest([{ front: '', back: '' }], {}), []);
});

check('count clamps to set size; no-shuffle keeps order', () => {
  const qs = S.buildMockTest(cards.slice(0, 3),
    { mode: 'written', count: 99, shuffle: false });
  eq(qs.map((q) => q.question), ['term0', 'term1', 'term2']);
});

check('quiz-only sets: multiple / written / mixed from authored questions', () => {
  const quiz = [
    { question: '2+2?', choices: ['3', '4'], answerIndex: 1 },
    { question: '3+3?', choices: ['6', '7'], answerIndex: 0 },
    { question: 'bad', choices: ['x'], answerIndex: 0 },
  ];
  const mc = S.buildMockTestFromQuiz(quiz, { mode: 'multiple', shuffle: false });
  assert.strictEqual(mc.length, 2);
  assert.strictEqual(mc[0].kind, 'choice');
  const written = S.buildMockTestFromQuiz(quiz, { mode: 'written', shuffle: false });
  assert.strictEqual(written[0].expected, '4');
  const mixed = S.buildMockTestFromQuiz(quiz, { mode: 'mixed', shuffle: false });
  eq(mixed.map((q) => q.kind), ['choice', 'written']);
  assert.strictEqual(
    S.buildMockTestFromQuiz(quiz, { mode: 'multiple', count: 1 }).length, 1);
});

check('legacy written blank exam still needs a self-mark', () => {
  const qs = S.questionsFromCards([{ front: 'Capital?', back: 'Hanoi' }]);
  assert.strictEqual(qs[0].kind, 'blank');
  assert.strictEqual(S.scoreExam(qs, ['Hanoi'], [null]).correct, 0);
  assert.strictEqual(S.scoreExam(qs, ['Hanoi'], [true]).correct, 1);
});

/* ---------------- spaced repetition helpers ---------------- */

check('SRS progression: Know 1 -> 3 -> 7 -> 7, Still learning resets to 1', () => {
  const t0 = 1700000000000;
  let card = { front: 'a', back: 'b' };
  let srs = S.scheduleSrs(card, true, t0);
  eq([srs.level, srs.intervalDays, srs.dueAt - t0], [1, 1, DAY]);
  card = { ...card, known: true, srs };
  srs = S.scheduleSrs(card, true, t0 + DAY);
  eq([srs.level, srs.intervalDays], [2, 3]);
  card = { ...card, srs };
  srs = S.scheduleSrs(card, true, t0 + 4 * DAY);
  eq([srs.level, srs.intervalDays], [3, 7]);
  card = { ...card, srs };
  srs = S.scheduleSrs(card, true, t0 + 11 * DAY);
  eq([srs.level, srs.intervalDays], [3, 7], 'caps at 7');
  srs = S.scheduleSrs({ ...card, srs }, false, t0 + 18 * DAY);
  eq([srs.level, srs.intervalDays], [0, 1], 'still learning resets');
  // Next Know after Still learning starts again at 1 day.
  srs = S.scheduleSrs({ front: 'a', back: 'b', srs }, true, t0 + 19 * DAY);
  assert.strictEqual(srs.intervalDays, 1);
});

check('SRS migration: old known due in 7 days, old unknown due now', () => {
  const t0 = 1700000000000;
  assert.strictEqual(S.normalizeSrs(null, true, t0).dueAt, t0 + 7 * DAY);
  assert.strictEqual(S.normalizeSrs(null, false, t0).dueAt, t0);
  assert.ok(S.isCardDue({ front: 'a', back: 'b' }, t0));
  assert.ok(!S.isCardDue({ front: 'a', back: 'b', known: true }, t0));
  const summary = S.flashcardDueSummary([
    { cards: [{ front: 'a', back: '1' }, { front: 'b', back: '2', known: true }] },
    { cards: [{ front: 'c', back: '3',
      srs: { level: 1, dueAt: t0 - DAY, intervalDays: 1 } }] },
  ], t0);
  eq(
    [summary.due, summary.total, summary.nextDueAt], [2, 3, t0 + 7 * DAY]);
  const due = S.dueCards([
    { front: 'later', back: 'x', srs: { level: 1, dueAt: t0 + DAY, intervalDays: 1 } },
    { front: 'now', back: 'y' },
  ], t0);
  eq(due.map((d) => d.index), [1]);
});

/* ---------------- flashcard-set storage ---------------- */

check('old stored set migrates once and the due dates stop moving', () => {
  store.clear();
  store.set('macnotes-flashcard-sets', JSON.stringify([{
    id: 'old-set', title: 'Old', createdAt: 1000,
    cards: [
      { front: 'known card', back: 'yes', known: true },
      { front: 'new card', back: 'no' },
    ],
    quiz: [],
  }]));
  const first = ai.listFlashcardSets()[0];
  assert.strictEqual(ai.flashcardDueCount(first), 1, 'only unknown due');
  const knownDueAt = first.cards[0].srs.dueAt;
  assert.ok(knownDueAt > Date.now() + 6 * DAY, 'known card due in ~7 days');
  assert.ok(store.get('macnotes-flashcard-sets').includes('"srs"'),
    'migration written back');
  const second = ai.listFlashcardSets()[0];
  assert.strictEqual(second.cards[0].srs.dueAt, knownDueAt, 'due date stable');
  assert.ok(ai._internals.flashcardSetMeta(second).includes('1 due now'));
});

check('Know / Still learning persist the schedule; reset makes all due', () => {
  store.clear();
  const saved = ai.saveFlashcardSet({
    title: 'SRS', cards: cards.slice(0, 3), quiz: [],
  });
  assert.strictEqual(ai.flashcardDueCount(saved), 3, 'new cards due now');
  const t0 = Date.now();
  let updated = ai.setFlashcardCardKnown(saved.id, 0, true, t0);
  assert.strictEqual(updated.cards[0].known, true);
  assert.strictEqual(updated.cards[0].srs.intervalDays, 1);
  assert.strictEqual(updated.cards[0].srs.dueAt, t0 + DAY);
  updated = ai.setFlashcardCardKnown(saved.id, 0, true, t0 + DAY);
  assert.strictEqual(updated.cards[0].srs.intervalDays, 3, 'second Know -> 3 days');
  updated = ai.setFlashcardCardKnown(saved.id, 0, false, t0 + 4 * DAY);
  assert.strictEqual(updated.cards[0].known, undefined);
  eq(
    [updated.cards[0].srs.level, updated.cards[0].srs.intervalDays], [0, 1]);
  const stored = ai.listFlashcardSets()[0];
  assert.strictEqual(stored.cards[0].srs.dueAt, t0 + 5 * DAY, 'schedule persisted');
  const reset = ai.resetFlashcardKnown(saved.id, t0);
  assert.strictEqual(ai.flashcardKnownCount(reset), 0);
  assert.strictEqual(ai.flashcardDueCount(reset, t0), 3, 'reset -> all due now');
});

check('editing a card keeps its schedule; a new card is due now', () => {
  store.clear();
  const saved = ai.saveFlashcardSet({
    title: 'Edit', cards: cards.slice(0, 2), quiz: [],
  });
  const t0 = Date.now();
  ai.setFlashcardCardKnown(saved.id, 1, true, t0);
  const edited = ai.updateFlashcardCard(saved.id, 1,
    { front: 'term1 edited', back: 'meaning1 edited' });
  assert.ok(edited.set, JSON.stringify(edited));
  assert.strictEqual(edited.set.cards[1].known, true);
  assert.strictEqual(edited.set.cards[1].srs.dueAt, t0 + DAY);
  const added = ai.addFlashcardCard(saved.id,
    { front: 'brand', back: 'new' });
  assert.ok(added.set, JSON.stringify(added));
  assert.ok(ai._internals.isCardDue(added.set.cards[2]), 'new card due now');
  const summary = ai.flashcardDueSummary();
  assert.strictEqual(summary.total, 3);
  assert.strictEqual(summary.due, 2);
});

/* ---------------- attempt persistence ---------------- */

check('organizer saves mode/direction/time limit (incl. none) + review', () => {
  const org = require(path.join(root, 'main/organizer.js'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cozyink-mock-'));
  try {
    const saved = org.saveExamAttempt(tmp, {
      title: 'Vocab', source: 'flashcard-set', mode: 'mixed',
      direction: 'meaning-term', timeLimitSec: null,
      correct: 7, total: 10, durationSec: 321, autoSubmitted: false,
      review: [{ question: 'apple', correct: false, answered: true,
        mode: 'written', expected: 'a fruit', answer: 'a vegetable' },
        { question: 'x'.repeat(5000), correct: true, answered: true, mode: 'bogus' }],
    });
    assert.strictEqual(saved.mode, 'mixed');
    assert.strictEqual(saved.direction, 'meaning-term');
    assert.strictEqual(saved.timeLimitSec, null, 'no time limit stored as null');
    assert.strictEqual(saved.review[0].expected, 'a fruit');
    assert.strictEqual(saved.review[1].question.length, 2000, 'review sanitized');
    assert.strictEqual(saved.review[1].mode, null);
    const timed = org.saveExamAttempt(tmp, {
      title: 'Timed', mode: 'multiple', timeLimitSec: 900,
      correct: 1, total: 2, durationSec: 60,
    });
    assert.strictEqual(timed.timeLimitSec, 900);
    assert.strictEqual(org.listExamAttempts(tmp).length, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

console.log('\n' + passed + ' checks passed');
