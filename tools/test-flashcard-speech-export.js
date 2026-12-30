#!/usr/bin/env node
/* Flashcard pronunciation + export tests (1.7 Issues 3-4) — pure
 * helpers from renderer/ai.js, no Electron, no network.
 * Asserts: Quizlet TSV shape (term<TAB>definition, pronunciation +
 * example appended to the definition side, tabs/newlines flattened),
 * Anki TSV shape (#separator/#html headers, Front/Back, quoting of
 * tab/quote/newline fields), export filenames, speech language
 * detection, voice picking, and speakFlashcardTerm stopping the
 * previous utterance / failing gracefully with no speech support.
 * Usage: node tools/test-flashcard-speech-export.js */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const repo = path.join(__dirname, '..');
const sandbox = { window: {}, console };
vm.createContext(sandbox);
vm.runInContext(
  fs.readFileSync(path.join(repo, 'renderer', 'ai.js'), 'utf8'), sandbox);
const I = sandbox.window.MacNotesAI._internals;

const set = {
  title: 'Topic 1: Computer types?',
  cards: [
    { word: 'algorithm', pronunciation: '/ˈælɡəˌrɪðəm/',
      meaning: 'thuật toán', example: 'A sorting algorithm.' },
    { word: 'variable', meaning: 'biến' },
    { front: 'What is a "bit"?\nReally?', back: '0 or 1\t(binary)' },
    { front: '', back: '' },
  ],
};

/* --- Quizlet: term<TAB>definition, one line per card --- */
assert.strictEqual(I.buildFlashcardExport(set, 'quizlet'),
  'algorithm\t/ˈælɡəˌrɪðəm/ thuật toán — Example: A sorting algorithm.\n' +
  'variable\tbiến\n' +
  'What is a "bit"? Really?\t0 or 1 (binary)\n');
assert.strictEqual(I.buildFlashcardExport([], 'quizlet'), '');
assert.strictEqual(
  I.buildFlashcardExport([{ word: 'x', example: 'See x.' }], 'quizlet'),
  'x\tExample: See x.\n');

/* --- Anki: headers + Front/Back, quoted when needed --- */
assert.strictEqual(I.buildFlashcardExport(set, 'anki'),
  '#separator:tab\n#html:false\n' +
  'algorithm\t"/ˈælɡəˌrɪðəm/\nthuật toán\nExample: A sorting algorithm."\n' +
  'variable\tbiến\n' +
  '"What is a ""bit""?\nReally?"\t"0 or 1\t(binary)"\n');
assert.strictEqual(I.buildFlashcardExport([], 'anki'),
  '#separator:tab\n#html:false\n');

/* --- filenames --- */
assert.strictEqual(I.flashcardExportFilename(set.title, 'quizlet'),
  'Topic-1-Computer-types-quizlet.txt');
assert.strictEqual(I.flashcardExportFilename(set.title, 'anki'),
  'Topic-1-Computer-types-anki.tsv');
assert.strictEqual(I.flashcardExportFilename('///', 'anki'),
  'flashcards-anki.tsv');
assert.strictEqual(I.flashcardExportFilename('', 'quizlet'),
  'flashcards-quizlet.txt');

/* --- speech text + language --- */
assert.strictEqual(I.flashcardSpeechText(set.cards[0]), 'algorithm');
assert.strictEqual(I.flashcardSpeechText({ front: '**bold** term' }),
  'bold term');
assert.strictEqual(I.detectSpeechLang('algorithm'), 'en-US');
assert.strictEqual(I.detectSpeechLang('thuật toán'), 'vi-VN');
assert.strictEqual(I.detectSpeechLang('こんにちは'), 'ja-JP');
assert.strictEqual(I.detectSpeechLang('안녕'), 'ko-KR');
assert.strictEqual(I.detectSpeechLang('你好'), 'zh-CN');
assert.strictEqual(I.detectSpeechLang('привет'), 'ru-RU');

/* --- voice picking: exact lang > same base > default --- */
const voices = [
  { name: 'Vi', lang: 'vi-VN', default: true },
  { name: 'US', lang: 'en-US' },
  { name: 'GB', lang: 'en-GB', localService: true },
];
assert.strictEqual(I.pickSpeechVoice(voices, 'en-US').name, 'US');
assert.strictEqual(I.pickSpeechVoice(voices, 'en-AU').name, 'GB');
assert.strictEqual(I.pickSpeechVoice(voices, 'fr-FR').name, 'Vi');
assert.strictEqual(I.pickSpeechVoice([], 'en-US'), null);

/* --- speaking: cancels previous, sets lang/voice/rate --- */
const spoken = [];
let cancels = 0;
class FakeUtterance { constructor(text) { this.text = text; } }
const synth = {
  cancel() { cancels++; },
  getVoices() { return voices; },
  speak(u) { spoken.push(u); },
};
assert.strictEqual(
  I.speakFlashcardTerm(set.cards[0], { synth, Utterance: FakeUtterance }),
  true);
assert.strictEqual(cancels, 1);
assert.strictEqual(spoken.length, 1);
assert.strictEqual(spoken[0].text, 'algorithm');
assert.strictEqual(spoken[0].lang, 'en-US');
assert.strictEqual(spoken[0].voice.name, 'US');
assert.strictEqual(spoken[0].rate, 0.95);

/* --- graceful when unavailable / nothing to say --- */
assert.strictEqual(I.speakFlashcardTerm(set.cards[0],
  { synth: null, Utterance: FakeUtterance }), false);
assert.strictEqual(I.speakFlashcardTerm({ front: '  ' },
  { synth, Utterance: FakeUtterance }), false);
assert.strictEqual(I.speakFlashcardTerm(set.cards[0],
  { synth: { speak() { throw new Error('no voice'); } },
    Utterance: FakeUtterance }), false);

console.log('test-flashcard-speech-export: all assertions passed');
