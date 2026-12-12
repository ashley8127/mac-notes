/* MacNotes AI layer (main process, Node) — Gemini features.
 *
 * The API key is provisioned OUTSIDE the repo: it lives in
 * <userData>/ai-config.json  (~/Library/Application Support/MacNotes/
 * ai-config.json on macOS) as {"geminiApiKey": "..."} and is written
 * there by Mie over SSH after install, so the owner never has to type
 * a key. Settings shows the status and offers an OPTIONAL field to
 * change it (setAiKey below). The key is never committed, never logged,
 * never returned to the renderer, and is excluded from library backup
 * zips (see exportLibraryZip in main/storage.js).
 *
 * Privacy: note content is sent to Google only when the owner presses
 * an AI button in the UI; nothing is sent in the background.
 *
 * All network calls go through generate(), which takes an injectable
 * fetch implementation so the QA harness can mock Gemini responses —
 * tests never make a real API call and never use a real key. */
const fs = require('fs');
const path = require('path');

/* Primary model + fallback chain, tried in order when a model 404s
   (model retired / not available for the key's project). */
const MODELS = ['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.0-flash'];
const API_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const NOT_SET_UP_MESSAGE = 'AI isn’t set up yet — ask Mie to set it up for you 🌸';
const MAX_TEXT_CHARS = 60000; // notebook text sent per request
const REQUEST_TIMEOUT_MS = 60000;

function configFile(baseDir) { return path.join(baseDir, 'ai-config.json'); }

function readConfig(baseDir) {
  try {
    const data = JSON.parse(fs.readFileSync(configFile(baseDir), 'utf8'));
    return data && typeof data === 'object' ? data : {};
  } catch { return {}; }
}

function readKey(baseDir) {
  const key = readConfig(baseDir).geminiApiKey;
  return typeof key === 'string' && key.trim() ? key.trim() : null;
}

/* Optional per-install model override in ai-config.json
   ({"geminiApiKey": "...", "model": "gemini-..."}); it becomes the
   head of the fallback chain. */
function modelChain(baseDir) {
  const override = readConfig(baseDir).model;
  if (typeof override === 'string' && /^[a-z0-9][a-z0-9.\-]*$/i.test(override.trim())) {
    return [override.trim(), ...MODELS.filter((m) => m !== override.trim())];
  }
  return MODELS.slice();
}

/* Status for the renderer. Deliberately never includes the key. */
function getAiStatus(baseDir) {
  return {
    configured: !!readKey(baseDir),
    model: modelChain(baseDir)[0],
    configFile: 'ai-config.json',
  };
}

/* Optional Settings field: save a replacement key (or clear it with an
   empty string). Written with owner-only permissions (0600). The key
   value is never logged or echoed back. */
function setAiKey(baseDir, key) {
  if (typeof key !== 'string') throw new Error('Invalid API key (needs a string)');
  const trimmed = key.trim();
  const file = configFile(baseDir);
  if (!trimmed) {
    fs.rmSync(file, { force: true });
    return getAiStatus(baseDir);
  }
  if (trimmed.length < 10 || /\s/.test(trimmed)) {
    throw new Error('That does not look like a Gemini API key — check for spaces or missing characters.');
  }
  const config = readConfig(baseDir);
  config.geminiApiKey = trimmed;
  fs.mkdirSync(baseDir, { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
  try { fs.chmodSync(file, 0o600); } catch { /* best effort */ }
  return getAiStatus(baseDir);
}

function notSetUpError() {
  const err = new Error(NOT_SET_UP_MESSAGE);
  err.code = 'AI_NOT_CONFIGURED';
  return err;
}

/* Strip anything that looks like the key out of an error message
   before it can reach the UI or a log. */
function redact(text, key) {
  let out = String(text == null ? '' : text);
  if (key) out = out.split(key).join('[redacted]');
  return out.replace(/AIza[0-9A-Za-z_\-]{10,}/g, '[redacted]');
}

function friendlyHttpError(status, detail, key) {
  const clean = redact(detail, key).slice(0, 300);
  let message;
  if (status === 400) message = 'Gemini rejected the request (400). The page or text may be too large, or the API key is malformed.';
  else if (status === 401 || status === 403) message = 'Gemini refused the API key (' + status + '). The key in ai-config.json may be wrong or disabled — ask Mie to check it.';
  else if (status === 429) message = 'Gemini rate limit reached (429) — the free tier is busy. Wait a minute and try again.';
  else if (status >= 500) message = 'Gemini is having trouble right now (' + status + '). Try again in a bit.';
  else message = 'Gemini request failed (' + status + ').';
  if (clean) message += ' Details: ' + clean;
  const err = new Error(message);
  err.status = status;
  return err;
}

/* One generateContent call with the model fallback chain.
   opts: {prompt, imageBase64, mimeType, json, fetchImpl, timeoutMs}
   Returns {text, model}. Throws friendly Errors; a 404 (unknown /
   retired model) moves on to the next model in the chain. */
async function generate(baseDir, opts) {
  opts = opts || {};
  const key = readKey(baseDir);
  if (!key) throw notSetUpError();
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new Error('This build of MacNotes has no network fetch available for AI.');
  }
  const parts = [];
  if (opts.prompt) parts.push({ text: String(opts.prompt) });
  if (opts.imageBase64) {
    parts.push({ inline_data: { mime_type: opts.mimeType || 'image/png', data: String(opts.imageBase64) } });
  }
  if (!parts.length) throw new Error('Nothing to send to Gemini (empty prompt).');
  const body = { contents: [{ role: 'user', parts }] };
  if (opts.json) body.generationConfig = { responseMimeType: 'application/json' };

  let lastError = null;
  for (const model of modelChain(baseDir)) {
    let res;
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = controller
      ? setTimeout(() => controller.abort(), opts.timeoutMs || REQUEST_TIMEOUT_MS) : null;
    try {
      res = await fetchImpl(API_BASE + '/' + encodeURIComponent(model) + ':generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify(body),
        signal: controller ? controller.signal : undefined,
      });
    } catch (err) {
      if (timer) clearTimeout(timer);
      if (err && err.name === 'AbortError') {
        throw new Error('Gemini took too long to answer — check your connection and try again.');
      }
      throw new Error('Could not reach Gemini — check your internet connection and try again. (' +
        redact(err && err.message ? err.message : err, key).slice(0, 200) + ')');
    }
    if (timer) clearTimeout(timer);

    let data = null;
    try { data = await res.json(); } catch { data = null; }
    if (!res.ok) {
      const detail = data && data.error && data.error.message ? data.error.message : '';
      lastError = friendlyHttpError(res.status, detail, key);
      if (res.status === 404) continue; // retired/unknown model: next in chain
      throw lastError;
    }
    const candidate = data && Array.isArray(data.candidates) ? data.candidates[0] : null;
    const textParts = candidate && candidate.content && Array.isArray(candidate.content.parts)
      ? candidate.content.parts.map((p) => (p && typeof p.text === 'string' ? p.text : ''))
      : [];
    const text = textParts.join('').trim();
    if (!text) {
      const blocked = data && data.promptFeedback && data.promptFeedback.blockReason;
      throw new Error(blocked
        ? 'Gemini declined to answer this one (' + blocked + '). Try a different page or question.'
        : 'Gemini returned an empty answer. Try again.');
    }
    return { text, model };
  }
  throw lastError || new Error('No Gemini model in the fallback chain answered.');
}

function clipText(text) {
  const clean = String(text || '').trim();
  if (clean.length <= MAX_TEXT_CHARS) return clean;
  return clean.slice(0, MAX_TEXT_CHARS) + '\n\n[Note text truncated here — the notebook is very long.]';
}

function requireText(text, what) {
  const clean = String(text || '').trim();
  if (!clean) {
    throw new Error('There is no text to work with yet. Recognize the handwriting first, then try ' +
      (what || 'again') + '.');
  }
  return clipText(clean);
}

/* a. Handwriting recognition (vision). Transcribes in the original
   language — the owner's notes are often Vietnamese even though the
   UI is English. */
async function recognizeHandwriting(baseDir, imageBase64, opts) {
  if (!imageBase64 || typeof imageBase64 !== 'string') {
    throw new Error('No page image was provided for recognition.');
  }
  const prompt = [
    'Transcribe ALL handwriting and printed text visible in this notebook page image, exactly as written.',
    'Keep the original language (it may be Vietnamese, English, or a mix) and preserve line breaks, lists, headings and formulas as plain text (write formulas in a readable linear form).',
    'Do not translate, summarise, correct spelling, or add commentary. Skip purely decorative stickers/drawings.',
    'If a word is truly unreadable, write [?] in its place.',
    'Return only the transcription.',
  ].join('\n');
  const out = await generate(baseDir, { ...opts, prompt, imageBase64, mimeType: 'image/png' });
  return { text: out.text, model: out.model };
}

/* b1. Summary of a page or a whole notebook (text supplied by renderer:
   text boxes + previously recognized handwriting). */
async function summarize(baseDir, input, opts) {
  input = input || {};
  const text = requireText(input.text, 'summarizing');
  const scope = input.scope === 'page' ? 'page' : 'notebook';
  const prompt = [
    'Summarise the following ' + scope + ' from a student notebook' +
      (input.title ? ' titled "' + String(input.title).slice(0, 120) + '"' : '') + '.',
    'Write the summary in the same language as the notes.',
    'Format: one short opening sentence, then bullet points (starting with "- ") for the key ideas, definitions and anything that looks exam-important. Bold key terms with **term**.',
    'Stay faithful to the notes — do not invent facts that are not in them. If something is unclear, say so briefly.',
    '',
    '--- NOTES ---',
    text,
  ].join('\n');
  const out = await generate(baseDir, { ...opts, prompt });
  return { text: out.text, model: out.model };
}

/* b2. Q&A chat about the notebook. history: [{role:'user'|'model', text}] */
async function chatAboutNotebook(baseDir, input, opts) {
  input = input || {};
  const text = requireText(input.text, 'asking questions');
  const question = String(input.question || '').trim();
  if (!question) throw new Error('Type a question first.');
  const history = (Array.isArray(input.history) ? input.history : [])
    .filter((h) => h && typeof h.text === 'string' && h.text.trim())
    .slice(-10)
    .map((h) => (h.role === 'model' ? 'Assistant: ' : 'Student: ') + h.text.trim().slice(0, 2000))
    .join('\n');
  const prompt = [
    'You are a friendly study assistant answering questions about a student notebook' +
      (input.title ? ' titled "' + String(input.title).slice(0, 120) + '"' : '') + '.',
    'Answer in the same language as the student\'s question. Be concise and clear; use short bullet points when listing.',
    'Base your answer on the notebook text below. If the notebook does not cover the question, say so plainly, then give a brief general explanation marked as general knowledge.',
    '',
    '--- NOTEBOOK TEXT ---',
    text,
    '--- END OF NOTEBOOK TEXT ---',
    history ? '\nConversation so far:\n' + history : '',
    '\nStudent: ' + question,
    'Assistant:',
  ].join('\n');
  const out = await generate(baseDir, { ...opts, prompt });
  return { text: out.text, model: out.model };
}

/* c. Flashcards + short quiz as structured JSON. */
function parseFlashcards(raw) {
  let text = String(raw || '').trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let data = null;
  try { data = JSON.parse(text); } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { data = JSON.parse(text.slice(start, end + 1)); } catch { data = null; }
    }
  }
  if (!data || typeof data !== 'object') {
    throw new Error('Gemini returned flashcards in an unexpected format. Try generating again.');
  }
  const cards = (Array.isArray(data.cards) ? data.cards : [])
    .filter((c) => c && String(c.front || '').trim() && String(c.back || '').trim())
    .slice(0, 20)
    .map((c) => ({ front: String(c.front).trim(), back: String(c.back).trim() }));
  const quiz = (Array.isArray(data.quiz) ? data.quiz : [])
    .filter((q) => q && String(q.question || '').trim() &&
      Array.isArray(q.choices) && q.choices.length >= 2 &&
      Number.isInteger(q.answerIndex) && q.answerIndex >= 0 && q.answerIndex < q.choices.length)
    .slice(0, 10)
    .map((q) => ({
      question: String(q.question).trim(),
      choices: q.choices.slice(0, 4).map((c) => String(c)),
      answerIndex: q.answerIndex,
      explanation: String(q.explanation || '').trim(),
    }));
  if (!cards.length && !quiz.length) {
    throw new Error('Gemini could not make flashcards from this text. Try a page with more content.');
  }
  return { cards, quiz };
}

async function makeFlashcards(baseDir, input, opts) {
  input = input || {};
  const text = requireText(input.text, 'making flashcards');
  const scope = input.scope === 'page' ? 'page' : 'notebook';
  const prompt = [
    'Create study flashcards and a short quiz from this ' + scope + ' of a student notebook' +
      (input.title ? ' titled "' + String(input.title).slice(0, 120) + '"' : '') + '.',
    'Use the same language as the notes. Base everything only on the notes.',
    'Return ONLY a JSON object (no markdown fences) with this exact shape:',
    '{"cards":[{"front":"question or term","back":"answer or definition"}],' +
      '"quiz":[{"question":"...","choices":["A","B","C","D"],"answerIndex":0,"explanation":"why"}]}',
    'Make 8-12 cards and 5 quiz questions (fewer if the notes are short). Each quiz question has exactly 4 choices and answerIndex is the 0-based index of the correct choice.',
    '',
    '--- NOTES ---',
    text,
  ].join('\n');
  const out = await generate(baseDir, { ...opts, prompt, json: true });
  const parsed = parseFlashcards(out.text);
  return { cards: parsed.cards, quiz: parsed.quiz, model: out.model };
}

/* d. Mind map: structured tree JSON the renderer lays out radially.
   Shape: {"title":"...","children":[{"label":"...","detail":"...",
   "children":[...]}]} — validated + capped here so a malformed or
   runaway model answer can never break the renderer layout. */
const MINDMAP_MAX_DEPTH = 4;
const MINDMAP_MAX_NODES = 60;

function parseMindMap(raw) {
  let text = String(raw || '').trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  let data = null;
  try { data = JSON.parse(text); } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { data = JSON.parse(text.slice(start, end + 1)); } catch { data = null; }
    }
  }
  if (!data || typeof data !== 'object') {
    throw new Error('Gemini returned a mind map in an unexpected format. Try generating again.');
  }
  let budget = MINDMAP_MAX_NODES;
  function cleanNode(node, depth) {
    if (!node || typeof node !== 'object' || budget <= 0) return null;
    const label = String(node.label || node.title || '').trim().slice(0, 80);
    if (!label) return null;
    budget--;
    const out = { label };
    const detail = String(node.detail || '').trim().slice(0, 160);
    if (detail) out.detail = detail;
    if (depth < MINDMAP_MAX_DEPTH && Array.isArray(node.children)) {
      const kids = node.children
        .map((child) => cleanNode(child, depth + 1))
        .filter(Boolean)
        .slice(0, 8);
      if (kids.length) out.children = kids;
    }
    return out;
  }
  const title = String(data.title || data.label || '').trim().slice(0, 80);
  const children = (Array.isArray(data.children) ? data.children : [])
    .map((child) => cleanNode(child, 2))
    .filter(Boolean)
    .slice(0, 8);
  if (!title || !children.length) {
    throw new Error('Gemini could not build a mind map from this text. Try a page with more content.');
  }
  return { title, children };
}

async function makeMindMap(baseDir, input, opts) {
  input = input || {};
  const text = requireText(input.text, 'making a mind map');
  const scope = input.scope === 'page' ? 'page' : 'notebook';
  const prompt = [
    'Turn the following ' + scope + ' of a student notebook' +
      (input.title ? ' titled "' + String(input.title).slice(0, 120) + '"' : '') +
      ' into a mind map for revision.',
    'Use the same language as the notes. Base everything only on the notes — do not invent facts.',
    'Return ONLY a JSON object (no markdown fences) with this exact shape:',
    '{"title":"central topic","children":[{"label":"main branch","detail":"one short phrase",' +
      '"children":[{"label":"sub-point","children":[{"label":"detail"}]}]}]}',
    'Make 4-7 main branches, each with 2-5 sub-points, and a third level only where it helps. ' +
      'Keep every label short (2-6 words) so it fits on a map node; put explanations in "detail".',
    '',
    '--- NOTES ---',
    text,
  ].join('\n');
  const out = await generate(baseDir, { ...opts, prompt, json: true });
  return { map: parseMindMap(out.text), model: out.model };
}


module.exports = {
  MODELS, NOT_SET_UP_MESSAGE,
  getAiStatus, setAiKey,
  generate, recognizeHandwriting, summarize, chatAboutNotebook, makeFlashcards,
  parseFlashcards, makeMindMap, parseMindMap,
};
