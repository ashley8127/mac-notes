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

/* d. Study-path advisor: a chat that suggests what to study and builds
   a day-by-day revision plan from the notebook text plus whatever
   local context the renderer could find (exam dates/countdown from
   the calendar + notebook metadata, upcoming events/reminders, and
   flashcard due counts / weak areas when a flashcard store exists).
   Context is sanitized + capped here so a malformed renderer payload
   can never bloat the prompt; missing context is stated, never
   invented. */
function cleanShort(value, max) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max || 120);
}
function sanitizeAdvisorContext(raw) {
  const ctx = raw && typeof raw === 'object' ? raw : {};
  const dateOk = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
  const list = (value, map, cap) => (Array.isArray(value) ? value : [])
    .map(map).filter(Boolean).slice(0, cap);
  const exams = list(ctx.exams, (e) => {
    if (!e || !dateOk(e.date) || !cleanShort(e.title)) return null;
    const days = Number.isInteger(e.daysLeft) ? Math.max(0, Math.min(3650, e.daysLeft)) : null;
    return {
      title: cleanShort(e.title), date: String(e.date),
      start: /^\d{2}:\d{2}$/.test(String(e.start || '')) ? String(e.start) : null,
      daysLeft: days,
    };
  }, 8);
  const upcoming = list(ctx.upcoming, (e) => {
    if (!e || !cleanShort(e.title)) return null;
    return {
      title: cleanShort(e.title),
      date: dateOk(e.date) ? String(e.date) : null,
      daysLeft: Number.isInteger(e.daysLeft) ? Math.max(0, Math.min(3650, e.daysLeft)) : null,
    };
  }, 8);
  let flashcards = null;
  if (ctx.flashcards && typeof ctx.flashcards === 'object') {
    const total = Number.isInteger(ctx.flashcards.total) ? Math.max(0, ctx.flashcards.total) : 0;
    const due = Number.isInteger(ctx.flashcards.due) ? Math.max(0, ctx.flashcards.due) : 0;
    const weakAreas = list(ctx.flashcards.weakAreas,
      (w) => cleanShort(w, 80) || null, 8);
    if (total > 0 || due > 0 || weakAreas.length) flashcards = { total, due, weakAreas };
  }
  return {
    today: dateOk(ctx.today) ? String(ctx.today) : null,
    exams, upcoming, flashcards,
  };
}

function advisorContextLines(ctx) {
  const lines = [];
  if (ctx.today) lines.push('Today is ' + ctx.today + '.');
  if (ctx.exams.length) {
    lines.push('Known exam dates (from the student calendar / notebook):');
    for (const e of ctx.exams) {
      lines.push('- ' + e.title + ' on ' + e.date + (e.start ? ' at ' + e.start : '') +
        (e.daysLeft != null ? ' (' + e.daysLeft + ' day(s) from today)' : ''));
    }
  } else {
    lines.push('No exam date is known from the calendar or notebook. Do not invent one; ' +
      'if a plan needs a horizon, use the one the student asked for (or 7 days) and say so.');
  }
  if (ctx.upcoming.length) {
    lines.push('Other upcoming calendar items / reminders:');
    for (const e of ctx.upcoming) {
      lines.push('- ' + e.title + (e.date ? ' on ' + e.date : '') +
        (e.daysLeft != null ? ' (' + e.daysLeft + ' day(s) from today)' : ''));
    }
  }
  if (ctx.flashcards) {
    lines.push('Flashcards for this notebook: ' + ctx.flashcards.total + ' total, ' +
      ctx.flashcards.due + ' due for review now.');
    if (ctx.flashcards.weakAreas.length) {
      lines.push('Weak areas from flashcard results: ' + ctx.flashcards.weakAreas.join('; ') + '.');
    }
  } else {
    lines.push('No saved flashcard progress is available for this notebook yet.');
  }
  return lines;
}

async function adviseStudy(baseDir, input, opts) {
  input = input || {};
  const question = String(input.question || '').trim();
  if (!question) throw new Error('Ask the study advisor something first.');
  const text = String(input.text || '').trim() ? clipText(input.text) : '';
  const ctx = sanitizeAdvisorContext(input.context);
  const history = (Array.isArray(input.history) ? input.history : [])
    .filter((h) => h && typeof h.text === 'string' && h.text.trim())
    .slice(-10)
    .map((h) => (h.role === 'model' ? 'Advisor: ' : 'Student: ') + h.text.trim().slice(0, 2000))
    .join('\n');
  const prompt = [
    'You are a warm, practical study advisor inside a student notebook app' +
      (input.title ? ', advising on the notebook titled "' + cleanShort(input.title) + '"' : '') + '.',
    'Reply in the language the student writes in. If they tapped a suggested English prompt but their notes are mainly in another language, reply in the language of the notes.',
    'Ground every suggestion in the notebook text and the local context below. Never invent exam dates, deadlines, flashcard counts or topics that are not there; if something is missing, say so in one short line and work with what exists.',
    'When the student asks for a revision plan: give a day-by-day plan with real calendar dates starting today (or the horizon they asked for), each day listing concrete topics from the notebook, a realistic session length (25-50 minute blocks with breaks), and one active-recall task (flashcards, self-quiz, or writing from memory). Put weak areas and due flashcards early and revisit them spaced out; schedule a timed mock / past-paper session before the exam day when an exam date is known, and keep the last day light. Do not plan study on or after an exam day for that exam.',
    'When they ask what to study today, pick the single highest-value next step first, then a short ordered list for the rest of the day.',
    'Be concise and encouraging, never guilt-trippy. Format with short headings and "- " bullets; bold key terms with **term**.',
    '',
    '--- LOCAL CONTEXT ---',
    ...advisorContextLines(ctx),
    '--- END OF LOCAL CONTEXT ---',
    '',
    text ? '--- NOTEBOOK TEXT (text boxes + recognized handwriting) ---\n' + text + '\n--- END OF NOTEBOOK TEXT ---'
      : '(No notebook text has been recognized yet, so advise from the title and context only, and suggest recognizing handwriting pages for a topic-level plan.)',
    history ? '\nConversation so far:\n' + history : '',
    '\nStudent: ' + question,
    'Advisor:',
  ].join('\n');
  const out = await generate(baseDir, { ...opts, prompt });
  return { text: out.text, model: out.model };
}


module.exports = {
  MODELS, NOT_SET_UP_MESSAGE,
  getAiStatus, setAiKey,
  generate, recognizeHandwriting, summarize, chatAboutNotebook, makeFlashcards, adviseStudy,
  sanitizeAdvisorContext,
  parseFlashcards,
};
