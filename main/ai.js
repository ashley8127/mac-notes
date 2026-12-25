/* CozyInk AI layer (main process, Node) — Gemini, Claude
 * (Anthropic) and OpenAI-compatible providers.
 *
 * Zero-setup path (the owner's normal case): Mie provisions the key
 * OUTSIDE the repo in ai-config.json inside the app-data folder as
 * {"geminiApiKey": "..."}, so the owner never has to type a key and
 * the defaults (Gemini, gemini-3.5-flash) just work.
 *
 * BUG FIXED HERE (0.5.0 "AI isn't set up yet" despite provisioning):
 * Electron derives app.getPath('userData') from the package.json
 * top-level "name"/"productName". This repo's package.json has
 * name "mac-notes" and only build.productName "CozyInk" (which
 * electron-builder uses for the .app bundle, NOT for userData), so
 * the real userData dir is ~/Library/Application Support/mac-notes
 * — while the key was provisioned under .../CozyInk/, a different
 * folder the app never looked in. Renaming the app now would move
 * userData and orphan the owner's library, so instead the config
 * lookup checks the real userData dir first and then the sibling
 * app-data folders a provisioner would plausibly write to
 * (CozyInk / mac-notes / ...). Saving AI settings migrates the
 * merged config into the real userData dir.
 *
 * Settings (provider, endpoint, model, key) persist in that same
 * ai-config.json (0600), never committed, never logged, never
 * returned to the renderer (status carries hasKey booleans only),
 * and excluded from library backup zips (see main/storage.js).
 * Every provider's key/endpoint/model is remembered separately
 * so switching provider back and forth loses nothing.
 *
 * Privacy: note content is sent to the chosen provider only when
 * the owner presses an AI button; nothing is sent in the background.
 *
 * All network calls go through generate(), which takes an injectable
 * fetch implementation so the QA harness can mock both providers —
 * tests never make a real API call and never use a real key. */
const fs = require('fs');
const path = require('path');

/* Gemini is the primary provider; default model gemini-3.5-flash.
   Fallback chain, tried in order when the DEFAULT model is
   unavailable on the owner's key — 404 (retired / not in the key's
   plan), 403 (model not allowed for the key) or 429 (per-model
   quota) — so an out-of-plan default never just errors. A model
   the owner explicitly picks is respected: its failure is
   reported (naming the model), not silently swapped. */
const MODELS = ['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.0-flash'];
const PROVIDERS = {
  gemini: {
    label: 'Gemini',
    defaultEndpoint: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-3.5-flash',
    modelOptions: ['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
  },
  claude: {
    label: 'Claude (Anthropic)',
    defaultEndpoint: 'https://api.anthropic.com/v1',
    defaultModel: 'claude-sonnet-4-5',
    // Anthropic model aliases (vision-capable); custom ids allowed too.
    modelOptions: ['claude-sonnet-4-5', 'claude-haiku-4-5', 'claude-opus-4-5', 'claude-sonnet-4-6'],
  },
  openai: {
    label: 'OpenAI-compatible',
    defaultEndpoint: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    modelOptions: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini', 'gpt-4.1', 'o4-mini'],
  },
};
const NOT_SET_UP_MESSAGE = 'AI isn’t set up yet — ask Mie to set it up for you, or add an API key in Settings 🌸';
const MAX_TEXT_CHARS = 60000; // notebook text sent per request
const REQUEST_TIMEOUT_MS = 60000;
/* Sibling app-data folder names checked for a provisioned
   ai-config.json when the real userData dir has none (see header).
   Only consulted when userData's own folder name is one of these,
   so tests in arbitrary temp dirs stay hermetic. */
const APP_DIR_NAMES = ['mac-notes', 'CozyInk', 'MacNotes', 'Mac Notes', 'macnotes', 'com.ashley8127.macnotes'];

function configFile(baseDir) { return path.join(baseDir, 'ai-config.json'); }

function candidateConfigFiles(baseDir) {
  const files = [configFile(baseDir)];
  const baseName = path.basename(path.resolve(baseDir));
  if (APP_DIR_NAMES.includes(baseName)) {
    for (const name of APP_DIR_NAMES) {
      if (name === baseName) continue;
      files.push(path.join(path.dirname(path.resolve(baseDir)), name, 'ai-config.json'));
    }
  }
  return files;
}

/* ---------- defensive config parsing ----------
   Provisioned files are written by hand/SSH, so tolerate: BOM,
   smart quotes, trailing commas, a bare key as the whole file,
   alternative field names (apiKey / key / token / baseUrl / ...),
   case variations, and a nested {"ai": {...}} wrapper. */
function parseConfigText(raw) {
  let text = String(raw == null ? '' : raw).replace(/^﻿/, '').trim();
  if (!text) return { config: {}, problem: 'empty' };
  if (!text.startsWith('{')) {
    // Bare key file: one whitespace-free token and nothing else.
    const token = text.replace(/\s+/g, '');
    if (/^[A-Za-z0-9._\-]{10,}$/.test(token)) return { config: { apiKey: token }, problem: null };
    return { config: {}, problem: 'unreadable' };
  }
  try { return { config: asObject(JSON.parse(text)), problem: null }; } catch { /* try repairs */ }
  const repaired = text
    .replace(/[“”]/g, '"').replace(/[‘’]/g, "'")
    .replace(/,\s*([}\]])/g, '$1');
  try { return { config: asObject(JSON.parse(repaired)), problem: null }; } catch { /* give up */ }
  return { config: {}, problem: 'unreadable' };
}
function asObject(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : {}; }

/* Case-insensitive field lookup across alias lists. */
function pick(obj, aliases) {
  if (!obj || typeof obj !== 'object') return undefined;
  const byLower = {};
  for (const k of Object.keys(obj)) byLower[k.toLowerCase()] = obj[k];
  for (const alias of aliases) {
    const v = byLower[alias.toLowerCase()];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

function cleanKey(value) {
  if (typeof value !== 'string') return null;
  // Strip wrapping quotes and any paste-wrapped whitespace/newlines.
  const key = value.trim().replace(/^["']|["']$/g, '').replace(/\s+/g, '');
  return key.length >= 8 ? key : null;
}

function normalizeProvider(value) {
  const v = String(value || '').trim().toLowerCase();
  if (['gemini', 'google', 'google-gemini', 'googleai', 'google-ai'].includes(v)) return 'gemini';
  if (['claude', 'anthropic', 'claude-anthropic', 'anthropic-claude'].includes(v)) return 'claude';
  if (['openai', 'openai-compatible', 'openai_compatible', 'compatible', 'custom'].includes(v)) return 'openai';
  return null;
}

function normalizeModel(value) {
  if (typeof value !== 'string') return null;
  const model = value.trim();
  // Allows provider-prefixed ids like meta-llama/llama-3.1-8b or qwen2.5-vl:7b.
  return /^[A-Za-z0-9][A-Za-z0-9._\-/:]{0,199}$/.test(model) ? model : null;
}

/* Validate + normalize a base URL. http is allowed so local
   OpenAI-compatible servers (Ollama, LM Studio) work. Credentials
   in the URL are refused (the key belongs in the key field). */
function normalizeEndpoint(value, provider) {
  const fallback = PROVIDERS[provider].defaultEndpoint;
  if (typeof value !== 'string' || !value.trim()) return { endpoint: fallback, valid: true, isDefault: true };
  let url;
  try { url = new URL(value.trim()); } catch { return { endpoint: null, valid: false, isDefault: false }; }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    return { endpoint: null, valid: false, isDefault: false };
  }
  let endpoint = (url.origin + url.pathname).replace(/\/+$/, '');
  // Accept a pasted full request URL and reduce it to the base.
  endpoint = endpoint.replace(/\/chat\/completions$/i, '');
  endpoint = endpoint.replace(/\/messages$/i, '');
  endpoint = endpoint.replace(/\/models\/[^/]+:generateContent$/i, '');
  if (provider === 'gemini') endpoint = endpoint.replace(/\/models$/i, '');
  return { endpoint, valid: true, isDefault: endpoint === fallback };
}

function isLocalEndpoint(endpoint) {
  try {
    const host = new URL(endpoint).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' ||
      host.endsWith('.local') || /^192\.168\./.test(host) || /^10\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host);
  } catch { return false; }
}

/* Read + merge every candidate config file. The real userData file
   wins field-by-field; sibling (provisioned) files fill the gaps,
   which is what makes the CozyInk-folder key work with zero setup.
   Returns the raw merged object plus diagnostics for Settings. */
function readMergedConfig(baseDir) {
  const merged = {};
  let foundFile = false;
  let problem = null;
  // Lowest priority first so higher-priority fields overwrite.
  const files = candidateConfigFiles(baseDir).slice().reverse();
  for (const file of files) {
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); } catch { continue; }
    foundFile = true;
    const parsed = parseConfigText(raw);
    if (parsed.problem && !problem) problem = parsed.problem;
    const nested = asObject(pick(parsed.config, ['ai', 'settings', 'config']));
    Object.assign(merged, nested, parsed.config);
    delete merged.ai; delete merged.settings; delete merged.config;
  }
  return { config: merged, foundFile, problem: foundFile ? problem : null };
}

function readConfig(baseDir) { return readMergedConfig(baseDir).config; }

/* Per-provider saved settings extracted from a raw config object.
   Legacy shapes: {"geminiApiKey": "..."} (provisioned), optional
   "model" override, generic apiKey/key belonging to the selected
   provider. New shape keeps a providers:{gemini:{...},openai:{...}}
   block plus top-level provider/endpoint/model mirrors.
   Provisioned Claude keys may arrive as anthropicApiKey/claudeApiKey. */
/* Which provider a config selects. Explicit provider field wins;
   a provisioned file carrying only an Anthropic (or OpenAI) key and
   no Gemini key selects that provider, so {"anthropicApiKey": ...}
   works zero-setup just like {"geminiApiKey": ...}. */
function selectedProvider(config) {
  const explicit = normalizeProvider(pick(config, ['provider', 'providerType', 'type']));
  if (explicit) return explicit;
  const hasGemini = !!cleanKey(pick(config, ['geminiApiKey', 'gemini_api_key', 'googleApiKey']));
  if (!hasGemini && cleanKey(pick(config, ['anthropicApiKey', 'anthropic_api_key', 'claudeApiKey', 'claude_api_key']))) return 'claude';
  if (!hasGemini && cleanKey(pick(config, ['openaiApiKey', 'openai_api_key']))) return 'openai';
  return 'gemini';
}

function providerSettings(config, provider) {
  const block = asObject(asObject(config.providers)[provider]);
  const selected = selectedProvider(config);
  const isSelected = provider === selected;
  let key = cleanKey(pick(block, ['apiKey', 'key', 'token', 'accessToken']));
  if (!key && provider === 'gemini') key = cleanKey(pick(config, ['geminiApiKey', 'gemini_api_key', 'googleApiKey']));
  if (!key && provider === 'claude') key = cleanKey(pick(config, ['anthropicApiKey', 'anthropic_api_key', 'claudeApiKey', 'claude_api_key']));
  if (!key && provider === 'openai') key = cleanKey(pick(config, ['openaiApiKey', 'openai_api_key']));
  if (!key && isSelected) key = cleanKey(pick(config, ['apiKey', 'api_key', 'key', 'token', 'accessToken']));
  const endpointRaw = pick(block, ['endpoint', 'baseUrl', 'baseURL', 'apiBase', 'api_base', 'url']) ||
    (isSelected ? pick(config, ['endpoint', 'baseUrl', 'baseURL', 'apiBase', 'api_base', 'url']) : undefined);
  const endpoint = normalizeEndpoint(endpointRaw, provider);
  const modelRaw = pick(block, ['model', 'modelName']) ||
    (isSelected ? pick(config, ['model', 'modelName']) : undefined);
  const model = normalizeModel(modelRaw);
  return {
    provider,
    apiKey: key,
    hasKey: !!key,
    endpoint: endpoint.valid ? endpoint.endpoint : PROVIDERS[provider].defaultEndpoint,
    endpointInvalid: !endpoint.valid,
    model: model || PROVIDERS[provider].defaultModel,
    modelExplicit: !!model,
  };
}

/* The effective settings generate() will use. Local endpoints
   (Ollama etc., or a local Anthropic-compatible proxy) usually need
   no key, so they count as configured without one; everywhere else
   a key is required. */
function resolveAiSettings(baseDir) {
  const { config, foundFile, problem } = readMergedConfig(baseDir);
  const provider = selectedProvider(config);
  const current = providerSettings(config, provider);
  const keyOptional = provider !== 'gemini' && isLocalEndpoint(current.endpoint);
  return {
    ...current,
    label: PROVIDERS[provider].label,
    configured: current.hasKey || keyOptional,
    keyOptional,
    configFound: foundFile,
    configProblem: !current.hasKey && foundFile ? (problem || 'no-key') : null,
    saved: Object.fromEntries(Object.keys(PROVIDERS).map((name) =>
      [name, publicProviderSettings(providerSettings(config, name))])),
  };
}
function publicProviderSettings(s) {
  return { endpoint: s.endpoint, model: s.model, hasKey: s.hasKey };
}

function readKey(baseDir) { return resolveAiSettings(baseDir).apiKey; }

/* Status for the renderer. Deliberately never includes any key. */
function getAiStatus(baseDir) {
  const s = resolveAiSettings(baseDir);
  return {
    configured: s.configured,
    provider: s.provider,
    providerLabel: s.label,
    model: s.model,
    endpoint: s.endpoint,
    hasKey: s.hasKey,
    keyOptional: s.keyOptional,
    configFound: s.configFound,
    configProblem: s.configProblem,
    configFile: 'ai-config.json',
    saved: s.saved,
    providers: Object.fromEntries(Object.entries(PROVIDERS).map(([name, meta]) => [name, {
      label: meta.label, defaultEndpoint: meta.defaultEndpoint,
      defaultModel: meta.defaultModel, modelOptions: meta.modelOptions.slice(),
    }])),
  };
}

function writeConfig(baseDir, config) {
  const file = configFile(baseDir);
  fs.mkdirSync(baseDir, { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(config, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  fs.renameSync(tmp, file);
  try { fs.chmodSync(file, 0o600); } catch { /* best effort */ }
}

/* Build the canonical on-disk shape from effective per-provider
   settings, preserving the legacy geminiApiKey mirror so older
   builds still find the provisioned key. */
function canonicalConfig(provider, perProvider) {
  const config = { provider };
  const current = perProvider[provider];
  config.endpoint = current.endpoint;
  config.model = current.model;
  config.providers = {};
  for (const name of Object.keys(PROVIDERS)) {
    const s = perProvider[name];
    config.providers[name] = { endpoint: s.endpoint, model: s.model };
    if (s.apiKey) config.providers[name].apiKey = s.apiKey;
  }
  if (perProvider.gemini.apiKey) config.geminiApiKey = perProvider.gemini.apiKey;
  if (perProvider.claude.apiKey) config.anthropicApiKey = perProvider.claude.apiKey;
  if (current.apiKey) config.apiKey = current.apiKey;
  return config;
}

function currentPerProvider(baseDir) {
  const { config } = readMergedConfig(baseDir);
  return Object.fromEntries(Object.keys(PROVIDERS).map((name) =>
    [name, providerSettings(config, name)]));
}

/* Remove one provider's key from every candidate file, so a key
   provisioned in a sibling folder cannot resurrect after the owner
   presses "Remove key". Files left with nothing useful are deleted. */
function scrubKeyFromCandidates(baseDir, provider) {
  for (const file of candidateConfigFiles(baseDir)) {
    let raw;
    try { raw = fs.readFileSync(file, 'utf8'); } catch { continue; }
    const { config } = parseConfigText(raw);
    const selected = selectedProvider(config);
    if (provider === 'gemini') { delete config.geminiApiKey; delete config.gemini_api_key; delete config.googleApiKey; }
    if (provider === 'claude') {
      delete config.anthropicApiKey; delete config.anthropic_api_key;
      delete config.claudeApiKey; delete config.claude_api_key;
    }
    if (provider === 'openai') { delete config.openaiApiKey; delete config.openai_api_key; }
    if (selected === provider) {
      delete config.apiKey; delete config.api_key; delete config.key; delete config.token;
    }
    if (config.providers && config.providers[provider]) {
      delete config.providers[provider].apiKey;
      delete config.providers[provider].key;
    }
    const remaining = JSON.stringify(config);
    if (remaining === '{}' || !/[A-Za-z0-9]{8,}/.test(remaining.replace(/"[^"]*":/g, ''))) {
      fs.rmSync(file, { force: true });
    } else if (file !== configFile(baseDir)) {
      try {
        fs.writeFileSync(file, JSON.stringify(config, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
      } catch { /* sibling may be read-only; primary scrub still applies */ }
    }
  }
}

/* Settings save: {provider, endpoint, model, apiKey?, clearKey?}.
   An empty/absent apiKey keeps the saved key for that provider.
   Writes the merged config into the real userData dir (migrating a
   provisioned sibling-folder key along the way). */
function setAiSettings(baseDir, patch) {
  patch = asObject(patch);
  const provider = normalizeProvider(patch.provider);
  if (!provider) throw new Error('Choose an AI provider first (Gemini, Claude or OpenAI-compatible).');
  const endpoint = normalizeEndpoint(patch.endpoint, provider);
  if (!endpoint.valid) {
    throw new Error('That endpoint does not look like a valid URL. Use something like ' +
      PROVIDERS[provider].defaultEndpoint + ' (no key or password inside the URL).');
  }
  const model = normalizeModel(patch.model);
  if (!model) {
    throw new Error('That model name does not look right — pick one from the list or type a model id without spaces.');
  }
  const perProvider = currentPerProvider(baseDir);
  const target = perProvider[provider];
  target.endpoint = endpoint.endpoint;
  target.model = model;
  target.modelExplicit = true;
  if (patch.clearKey) {
    target.apiKey = null;
    target.hasKey = false;
    scrubKeyFromCandidates(baseDir, provider);
  } else if (typeof patch.apiKey === 'string' && patch.apiKey.trim()) {
    const key = patch.apiKey.trim();
    if (key.length < 8 || /\s/.test(key)) {
      throw new Error('That does not look like an API key — check for spaces or missing characters.');
    }
    target.apiKey = key;
    target.hasKey = true;
  }
  writeConfig(baseDir, canonicalConfig(provider, perProvider));
  return getAiStatus(baseDir);
}

/* Legacy optional Settings field / provisioning helper: save a
   replacement Gemini key, or clear ALL AI config with ''. */
function setAiKey(baseDir, key) {
  if (typeof key !== 'string') throw new Error('Invalid API key (needs a string)');
  const trimmed = key.trim();
  if (!trimmed) {
    for (const file of candidateConfigFiles(baseDir)) fs.rmSync(file, { force: true });
    return getAiStatus(baseDir);
  }
  if (trimmed.length < 10 || /\s/.test(trimmed)) {
    throw new Error('That does not look like a Gemini API key — check for spaces or missing characters.');
  }
  const perProvider = currentPerProvider(baseDir);
  perProvider.gemini.apiKey = trimmed;
  perProvider.gemini.hasKey = true;
  const provider = resolveAiSettings(baseDir).provider;
  writeConfig(baseDir, canonicalConfig(provider, perProvider));
  return getAiStatus(baseDir);
}

function notSetUpError() {
  const err = new Error(NOT_SET_UP_MESSAGE);
  err.code = 'AI_NOT_CONFIGURED';
  return err;
}

/* Strip anything that looks like a key out of an error message
   before it can reach the UI or a log. */
function redact(text, key) {
  let out = String(text == null ? '' : text);
  if (key) out = out.split(key).join('[redacted]');
  return out
    .replace(/AIza[0-9A-Za-z_\-]{10,}/g, '[redacted]')
    .replace(/AQ\.[0-9A-Za-z._\-]{10,}/g, '[redacted]')
    .replace(/sk-ant-[0-9A-Za-z_\-]{10,}/g, '[redacted]')
    .replace(/sk-[0-9A-Za-z_\-]{10,}/g, '[redacted]')
    .replace(/x-api-key\s*[:=]\s*[0-9A-Za-z._\-]+/gi, 'x-api-key: [redacted]')
    .replace(/Bearer\s+[0-9A-Za-z._\-]+/gi, 'Bearer [redacted]');
}

function friendlyHttpError(settings, status, detail) {
  const label = settings.label;
  const clean = redact(detail, settings.apiKey).slice(0, 300);
  let message;
  if (status === 400 && isAuthErrorDetail(detail)) message = label + ' refused the API key for model “' + settings.model + '” (400). The key saved in Settings may be wrong, disabled, not allowed this model, or for a different provider — check Settings → AI.';
  else if (status === 400) message = label + ' rejected the request for model “' + settings.model + '” (400). The page or text may be too large, or the model/endpoint settings may not match this provider.';
  else if (status === 401 || status === 403) message = label + ' refused the API key for model “' + settings.model + '” (' + status + '). The key saved in Settings may be wrong, disabled, not allowed this model, or for a different provider — check Settings → AI.';
  else if (status === 404) message = label + ' could not find the model “' + settings.model + '” at this endpoint (404). Pick another model or check the endpoint in Settings → AI.';
  else if (status === 429) message = label + ' rate limit reached for model “' + settings.model + '” (429) — the provider is busy or the quota for this model is used up. Wait a minute and try again.';
  else if (status === 529) message = label + ' model “' + settings.model + '” is overloaded right now (529). Wait a minute and try again.';
  else if (status >= 500) message = label + ' is having trouble with model “' + settings.model + '” right now (' + status + '). Try again in a bit.';
  else message = label + ' request for model “' + settings.model + '” failed (' + status + ').';
  if (clean) message += ' Details: ' + clean;
  const err = new Error(message);
  err.status = status;
  return err;
}

async function fetchJson(settings, fetchImpl, url, init, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), timeoutMs || REQUEST_TIMEOUT_MS) : null;
  let res;
  try {
    res = await fetchImpl(url, { ...init, signal: controller ? controller.signal : undefined });
  } catch (err) {
    if (err && err.name === 'AbortError') {
      throw new Error(settings.label + ' took too long to answer — check your connection and try again.');
    }
    throw new Error('Could not reach ' + settings.label + ' (' + settings.endpoint +
      ') — check your internet connection and the endpoint in Settings → AI. (' +
      redact(err && err.message ? err.message : err, settings.apiKey).slice(0, 200) + ')');
  } finally {
    if (timer) clearTimeout(timer);
  }
  let data = null;
  try { data = await res.json(); } catch { data = null; }
  return { res, data };
}

function errorDetail(data) {
  if (!data || typeof data !== 'object') return '';
  const err = data.error && typeof data.error === 'object' ? data.error : null;
  let message = '';
  if (err && err.message) message = String(err.message);
  else if (typeof data.error === 'string') message = data.error;
  else if (data.message) message = String(data.message);
  /* Keep the machine-readable code/reason too: Gemini reports a bad
     key as 400 INVALID_ARGUMENT with details[].reason
     API_KEY_INVALID, and OpenAI-compatible servers report auth as
     400 with code invalid_api_key — the message alone may not say
     either, and the streaming fallback classifier below needs it. */
  const codes = [];
  const addCode = (v) => {
    if (typeof v === 'string' && v && !message.includes(v) && !codes.includes(v)) {
      codes.push(v);
    }
  };
  if (err) {
    addCode(err.code); addCode(err.status); addCode(err.type); addCode(err.reason);
    if (Array.isArray(err.details)) {
      for (const d of err.details) {
        if (d && typeof d === 'object') { addCode(d.reason); addCode(d.code); }
      }
    }
  }
  addCode(data.code); addCode(data.type);
  if (!message) return codes.join(' ');
  return codes.length ? message + ' (' + codes.join(', ') + ')' : message;
}

/* ---------- streaming (Ask / Study advisor / Summarize) ----------
   When opts.onChunk is a function (and the request is plain text —
   JSON tools and handwriting recognition keep the one-shot path),
   the provider's SSE stream is read token-by-token and each text
   delta is handed to onChunk immediately, so the first words reach
   the bubble while the rest is still generating. The full text is
   still returned exactly like generate() always has.
   Graceful fallback: if the endpoint rejects/ignores streaming
   BEFORE any text arrives (404/405/501, a 400 whose detail
   implicates streaming being unsupported, a non-SSE body, or an
   empty stream — e.g. an OpenAI-compatible server without stream
   support), the error is tagged streamFallback and generate()
   retries once on the plain non-streaming path. Once text has
   streamed, a failure is reported as-is (retrying would silently
   regenerate a different answer); auth/rate-limit/server errors
   are never retried either — in particular a 400 that is really
   auth (Gemini API_KEY_INVALID, an OpenAI-compatible
   invalid_api_key) surfaces after the one call instead of being
   silently retried non-streaming, where it would fail again (or
   worse, mask the real problem behind a second error). */
function streamFallbackError(err) {
  err.streamFallback = true;
  return err;
}

/* Does a 400 detail say streaming itself is the problem (as opposed
   to the request, the model, or the key)? Auth/api-key detail
   always wins: that error must surface, never fall back. */
function isAuthErrorDetail(detail) {
  return /api[\s_-]?key|invalid_api_key|authentication|unauthori[sz]ed|invalid[\s_-]?credentials|incorrect[\s_-]?key|x-api-key|x-goog-api-key|bearer[\s_-]?token|access[\s_-]?denied/i
    .test(String(detail || ''));
}
function streamUnsupportedDetail(detail) {
  const text = String(detail || '');
  if (isAuthErrorDetail(text)) return false;
  const mentionsStreaming =
    /stream(?:ing|GenerateContent)?\b|server[\s-]sent[\s-]events|\bsse\b|alt=sse/i.test(text);
  if (!mentionsStreaming) return false;
  return /unsupported|not[\s_-]?supported|does(?:n'?t| not) support|unknown|unrecogni[sz]ed|invalid|not[\s_-]?allowed|not[\s_-]?enabled|not[\s_-]?available|unavailable|not[\s_-]?implemented|disabled|unexpected|no[\s_-]?such|can(?:not|'t) stream/i.test(text);
}

/* POST and return the raw response for SSE reading. The abort
   timer is an IDLE timeout: reset on every chunk read (see
   readSse), so a long answer may take longer than
   REQUEST_TIMEOUT_MS in total but a stalled stream still fails. */
async function fetchStream(settings, fetchImpl, url, init, timeoutMs) {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const idleMs = timeoutMs || REQUEST_TIMEOUT_MS;
  let timer = null;
  const arm = () => {
    if (!controller) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => controller.abort(), idleMs);
  };
  const disarm = () => { if (timer) clearTimeout(timer); timer = null; };
  arm();
  let res;
  try {
    res = await fetchImpl(url, { ...init, signal: controller ? controller.signal : undefined });
  } catch (err) {
    disarm();
    if (err && err.name === 'AbortError') {
      throw new Error(settings.label + ' took too long to answer — check your connection and try again.');
    }
    throw new Error('Could not reach ' + settings.label + ' (' + settings.endpoint +
      ') — check your internet connection and the endpoint in Settings → AI. (' +
      redact(err && err.message ? err.message : err, settings.apiKey).slice(0, 200) + ')');
  }
  return { res, arm, disarm, signal: controller ? controller.signal : null };
}

/* Read an SSE body event by event. Handles events split across
   network chunks, CRLF, multi-line data: fields and [DONE].
   onEvent(parsedJson) may throw to abort with that error. */
async function readSse(settings, stream, onEvent) {
  const { res, arm, disarm } = stream;
  const decoder = new TextDecoder();
  let buffer = '';
  const dispatch = (rawEvent) => {
    const dataLines = [];
    for (const line of rawEvent.split(/\r?\n/)) {
      if (line.startsWith('data:')) dataLines.push(line.slice(5).replace(/^ /, ''));
    }
    if (!dataLines.length) return;
    const data = dataLines.join('\n').trim();
    if (!data || data === '[DONE]') return;
    let parsed = null;
    try { parsed = JSON.parse(data); } catch { return; } // keep-alive junk
    onEvent(parsed);
  };
  const feed = (text) => {
    buffer += text;
    let m;
    while ((m = /\r?\n\r?\n/.exec(buffer)) !== null) {
      dispatch(buffer.slice(0, m.index));
      buffer = buffer.slice(m.index + m[0].length);
    }
  };
  let reader = null;
  try {
    const body = res.body;
    if (body && typeof body.getReader === 'function') {
      reader = body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        arm();
        feed(decoder.decode(value, { stream: true }));
      }
    } else if (body && typeof body[Symbol.asyncIterator] === 'function') {
      for await (const chunk of body) {
        arm();
        feed(typeof chunk === 'string' ? chunk : decoder.decode(chunk, { stream: true }));
      }
    } else if (typeof res.text === 'function') {
      feed(await res.text());
    } else {
      throw streamFallbackError(new Error(settings.label + ' returned no readable stream.'));
    }
    feed(decoder.decode());
    if (buffer.trim()) dispatch(buffer);
  } catch (err) {
    if (reader) { try { await reader.cancel(); } catch { /* already closed */ } }
    if (err && err.name === 'AbortError') {
      throw new Error(settings.label + ' took too long to answer — check your connection and try again.');
    }
    throw err;
  } finally {
    disarm();
  }
}

/* Error body of a failed streaming request (JSON if it parses). */
async function streamErrorData(res) {
  try { return await res.json(); } catch { /* not JSON */ }
  try { const t = await res.text(); return t ? { message: t.slice(0, 300) } : null; }
  catch { return null; }
}

/* Shared streaming driver: POST, check status, then either read
   SSE deltas via extract(event) or — when the server ignored the
   stream flag and answered plain JSON — emit that whole answer as
   one chunk via extractFinal(data). Returns {text, model}. */
async function streamRequest(settings, opts, fetchImpl, spec) {
  const stream = await fetchStream(settings, fetchImpl, spec.url, {
    method: 'POST', headers: spec.headers, body: JSON.stringify(spec.body),
  }, opts.timeoutMs);
  const { res } = stream;
  if (!res.ok) {
    stream.disarm();
    const detail = errorDetail(await streamErrorData(res));
    const err = friendlyHttpError({ ...settings, model: spec.model || settings.model },
      res.status, detail);
    // The endpoint may simply not do streaming; let generate()
    // retry non-streaming. 404/405/501 say that by themselves, but
    // a 400 only falls back when its detail implicates streaming
    // being unsupported — a 400 that is really auth (Gemini
    // API_KEY_INVALID, OpenAI-compatible invalid_api_key) or any
    // other bad request would fail the same way non-streaming, so
    // it surfaces after this one call. 401/403/429/5xx likewise
    // (Gemini's model chain handles its own 403/429/404 first).
    if ([404, 405, 501].includes(res.status) ||
        (res.status === 400 && streamUnsupportedDetail(detail))) {
      throw streamFallbackError(err);
    }
    throw err;
  }
  const contentType = res.headers && typeof res.headers.get === 'function'
    ? String(res.headers.get('content-type') || '') : '';
  let text = '';
  let model = spec.model || settings.model;
  const emit = (delta) => {
    if (!delta) return;
    text += delta;
    opts.onChunk(delta);
  };
  if (/application\/json/i.test(contentType) && typeof res.json === 'function') {
    stream.disarm();
    const data = await res.json().catch(() => null);
    const whole = data ? spec.extractFinal(data) : '';
    if (data && data.model) model = data.model;
    if (!whole) throw streamFallbackError(new Error(settings.label + ' returned an empty answer. Try again.'));
    emit(whole);
    return { text: text.trim(), model };
  }
  await readSse(settings, stream, (event) => {
    const out = spec.extract(event) || {};
    if (out.model) model = out.model;
    if (out.error) throw out.error;
    emit(out.delta || '');
  });
  if (!text.trim()) {
    throw streamFallbackError(new Error(settings.label + ' returned an empty answer. Try again.'));
  }
  return { text: text.trim(), model };
}

function geminiBody(opts) {
  const parts = [];
  if (opts.prompt) parts.push({ text: String(opts.prompt) });
  if (opts.imageBase64) {
    parts.push({ inline_data: { mime_type: opts.mimeType || 'image/png', data: String(opts.imageBase64) } });
  }
  if (!parts.length) throw new Error('Nothing to send to Gemini (empty prompt).');
  const body = { contents: [{ role: 'user', parts }] };
  if (opts.json) body.generationConfig = { responseMimeType: 'application/json' };
  return body;
}
function geminiText(data) {
  const candidate = data && Array.isArray(data.candidates) ? data.candidates[0] : null;
  const parts = candidate && candidate.content && Array.isArray(candidate.content.parts)
    ? candidate.content.parts : [];
  return parts.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('');
}

/* Gemini native generateContent, with the default-model fallback
   chain on 404 (see MODELS note). */
async function generateGemini(settings, opts, fetchImpl) {
  const body = geminiBody(opts);

  const chain = settings.model === MODELS[0] ? MODELS.slice() : [settings.model];
  let lastError = null;
  for (const model of chain) {
    const { res, data } = await fetchJson(settings, fetchImpl,
      settings.endpoint + '/models/' + encodeURIComponent(model) + ':generateContent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.apiKey },
        body: JSON.stringify(body),
      }, opts.timeoutMs);
    if (!res.ok) {
      lastError = friendlyHttpError({ ...settings, model }, res.status, errorDetail(data));
      const unavailable = res.status === 404 || res.status === 403 || res.status === 429;
      if (unavailable && chain.length > 1 && model !== chain[chain.length - 1]) continue;
      if (chain.length > 1) {
        lastError.message += ' (tried ' + chain.join(' → ') + ')';
      }
      throw lastError;
    }
    const text = geminiText(data).trim();
    if (!text) {
      const blocked = data && data.promptFeedback && data.promptFeedback.blockReason;
      throw new Error(blocked
        ? 'Gemini declined to answer this one (' + blocked + '). Try a different page or question.'
        : 'Gemini returned an empty answer. Try again.');
    }
    return { text, model, provider: 'gemini' };
  }
  throw lastError || new Error('No Gemini model in the fallback chain answered.');
}

/* Gemini streaming: :streamGenerateContent?alt=sse, same model
   fallback chain as generateGemini (a model that is unavailable
   fails before any text, so the next model can still stream). */
async function streamGemini(settings, opts, fetchImpl) {
  const body = geminiBody(opts);
  const chain = settings.model === MODELS[0] ? MODELS.slice() : [settings.model];
  let lastError = null;
  for (const model of chain) {
    try {
      const out = await streamRequest(settings, opts, fetchImpl, {
        model,
        url: settings.endpoint + '/models/' + encodeURIComponent(model) +
          ':streamGenerateContent?alt=sse',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': settings.apiKey },
        body,
        extract: (event) => {
          const blocked = event && event.promptFeedback && event.promptFeedback.blockReason;
          if (blocked) {
            return { error: new Error('Gemini declined to answer this one (' + blocked +
              '). Try a different page or question.') };
          }
          return { delta: geminiText(event) };
        },
        extractFinal: (data) => geminiText(data).trim(),
      });
      return { text: out.text, model, provider: 'gemini' };
    } catch (err) {
      lastError = err;
      const unavailable = err.status === 404 || err.status === 403 || err.status === 429;
      if (unavailable && chain.length > 1 && model !== chain[chain.length - 1]) continue;
      if (chain.length > 1 && unavailable) {
        err.message += ' (tried ' + chain.join(' → ') + ')';
      }
      throw err;
    }
  }
  throw lastError || new Error('No Gemini model in the fallback chain answered.');
}

/* OpenAI-compatible /chat/completions (OpenAI, OpenRouter, Ollama,
   LM Studio, ...). Vision via image_url data URI. Some compatible
   servers reject response_format, so a 400 on a JSON request is
   retried once without it (the prompt already demands JSON). */
function openAiContent(opts) {
  if (opts.imageBase64) {
    const content = [];
    if (opts.prompt) content.push({ type: 'text', text: String(opts.prompt) });
    content.push({
      type: 'image_url',
      image_url: { url: 'data:' + (opts.mimeType || 'image/png') + ';base64,' + String(opts.imageBase64) },
    });
    return content;
  }
  if (opts.prompt) return String(opts.prompt);
  throw new Error('Nothing to send to the AI provider (empty prompt).');
}
function openAiHeaders(settings) {
  const headers = { 'Content-Type': 'application/json' };
  if (settings.apiKey) headers.Authorization = 'Bearer ' + settings.apiKey;
  return headers;
}
function openAiMessageText(data) {
  const choice = data && Array.isArray(data.choices) ? data.choices[0] : null;
  const message = choice && choice.message ? choice.message : {};
  if (typeof message.content === 'string') return message.content;
  if (Array.isArray(message.content)) {
    return message.content.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('');
  }
  return '';
}

async function generateOpenAi(settings, opts, fetchImpl) {
  const content = openAiContent(opts);
  const headers = openAiHeaders(settings);

  for (let attempt = 0; attempt < 2; attempt++) {
    const body = { model: settings.model, messages: [{ role: 'user', content }] };
    if (opts.json && attempt === 0) body.response_format = { type: 'json_object' };
    const { res, data } = await fetchJson(settings, fetchImpl,
      settings.endpoint + '/chat/completions', {
        method: 'POST', headers, body: JSON.stringify(body),
      }, opts.timeoutMs);
    if (!res.ok) {
      if (opts.json && attempt === 0 && (res.status === 400 || res.status === 422)) continue;
      throw friendlyHttpError(settings, res.status, errorDetail(data));
    }
    const text = openAiMessageText(data).trim();
    if (!text) {
      throw new Error(settings.label + ' returned an empty answer. ' +
        (opts.imageBase64
          ? 'The chosen model may not support images — pick a vision-capable model in Settings → AI.'
          : 'Try again.'));
    }
    return { text, model: (data && data.model) || settings.model, provider: 'openai' };
  }
  throw new Error(settings.label + ' request failed.');
}

/* OpenAI-compatible streaming: stream:true, SSE deltas at
   choices[0].delta.content. Servers that reject/ignore the flag
   fall back via streamRequest/streamFallback. */
async function streamOpenAi(settings, opts, fetchImpl) {
  const out = await streamRequest(settings, opts, fetchImpl, {
    url: settings.endpoint + '/chat/completions',
    headers: openAiHeaders(settings),
    body: {
      model: settings.model, stream: true,
      messages: [{ role: 'user', content: openAiContent(opts) }],
    },
    extract: (event) => {
      if (event && event.error) {
        return { error: new Error(settings.label + ' request failed. Details: ' +
          redact(errorDetail(event), settings.apiKey).slice(0, 300)) };
      }
      const choice = event && Array.isArray(event.choices) ? event.choices[0] : null;
      const delta = choice && (choice.delta || choice.message) ? (choice.delta || choice.message) : {};
      let text = '';
      if (typeof delta.content === 'string') text = delta.content;
      else if (Array.isArray(delta.content)) {
        text = delta.content.map((p) => (p && typeof p.text === 'string' ? p.text : '')).join('');
      }
      return { delta: text, model: event && event.model };
    },
    extractFinal: (data) => openAiMessageText(data).trim(),
  });
  return { text: out.text, model: out.model, provider: 'openai' };
}

/* Claude (Anthropic) Messages API: POST {endpoint}/messages with
   x-api-key + anthropic-version headers. Vision via a base64 image
   content block (image first, then the text prompt, as Anthropic
   recommends). max_tokens is required by the API; 8192 leaves room
   for a full-page transcription / summary / flashcard set. JSON
   output is prompt-driven (the flashcards prompt demands bare JSON
   and parseFlashcards tolerates fences), like the other providers. */
const ANTHROPIC_VERSION = '2023-06-01';
const CLAUDE_MAX_TOKENS = 8192;
function claudeBody(settings, opts, stream) {
  const content = [];
  if (opts.imageBase64) {
    content.push({
      type: 'image',
      source: { type: 'base64', media_type: opts.mimeType || 'image/png', data: String(opts.imageBase64) },
    });
  }
  if (opts.prompt) content.push({ type: 'text', text: String(opts.prompt) });
  if (!content.length) throw new Error('Nothing to send to Claude (empty prompt).');
  const body = { model: settings.model, max_tokens: CLAUDE_MAX_TOKENS, messages: [{ role: 'user', content }] };
  if (stream) body.stream = true;
  return body;
}
function claudeHeaders(settings) {
  const headers = { 'Content-Type': 'application/json', 'anthropic-version': ANTHROPIC_VERSION };
  if (settings.apiKey) headers['x-api-key'] = settings.apiKey;
  return headers;
}
function claudeText(data) {
  const blocks = data && Array.isArray(data.content) ? data.content : [];
  return blocks
    .map((b) => (b && b.type === 'text' && typeof b.text === 'string' ? b.text : ''))
    .join('');
}

async function generateClaude(settings, opts, fetchImpl) {
  const headers = claudeHeaders(settings);
  const body = claudeBody(settings, opts, false);
  const { res, data } = await fetchJson(settings, fetchImpl,
    settings.endpoint + '/messages', {
      method: 'POST', headers, body: JSON.stringify(body),
    }, opts.timeoutMs);
  if (!res.ok) throw friendlyHttpError(settings, res.status, errorDetail(data));
  if (data && data.stop_reason === 'refusal') {
    throw new Error('Claude declined to answer this one. Try a different page or question.');
  }
  const text = claudeText(data).trim();
  if (!text) {
    throw new Error('Claude returned an empty answer. ' +
      (opts.imageBase64
        ? 'The chosen model may not support images — pick a vision-capable Claude model in Settings → AI.'
        : 'Try again.'));
  }
  return { text, model: (data && data.model) || settings.model, provider: 'claude' };
}

/* Claude streaming: stream:true, SSE content_block_delta events
   carrying delta.text; a refusal stop_reason or an error event
   mid-stream is reported, never silently retried. */
async function streamClaude(settings, opts, fetchImpl) {
  const out = await streamRequest(settings, opts, fetchImpl, {
    url: settings.endpoint + '/messages',
    headers: claudeHeaders(settings),
    body: claudeBody(settings, opts, true),
    extract: (event) => {
      if (!event || typeof event !== 'object') return {};
      if (event.type === 'error') {
        return { error: new Error('Claude request failed. Details: ' +
          redact(errorDetail(event), settings.apiKey).slice(0, 300)) };
      }
      if (event.type === 'message_start' && event.message) {
        return { model: event.message.model };
      }
      if (event.type === 'message_delta' && event.delta &&
          event.delta.stop_reason === 'refusal') {
        return { error: new Error('Claude declined to answer this one. Try a different page or question.') };
      }
      if (event.type === 'content_block_delta' && event.delta &&
          event.delta.type === 'text_delta' && typeof event.delta.text === 'string') {
        return { delta: event.delta.text };
      }
      return {};
    },
    extractFinal: (data) => (data && data.stop_reason === 'refusal' ? '' : claudeText(data).trim()),
  });
  return { text: out.text, model: out.model, provider: 'claude' };
}

/* One AI call through the configured provider.
   opts: {prompt, imageBase64, mimeType, json, fetchImpl, timeoutMs,
          onChunk} — onChunk(delta) streams plain-text answers
   token-by-token (see streaming note above); JSON and image
   requests stay one-shot. Returns {text, model, provider}. */
async function generate(baseDir, opts) {
  opts = opts || {};
  const settings = resolveAiSettings(baseDir);
  if (!settings.configured) throw notSetUpError();
  const fetchImpl = opts.fetchImpl || globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    throw new Error('This build of CozyInk has no network fetch available for AI.');
  }
  const oneShot = () => settings.provider === 'claude'
    ? generateClaude(settings, opts, fetchImpl)
    : settings.provider === 'openai'
      ? generateOpenAi(settings, opts, fetchImpl)
      : generateGemini(settings, opts, fetchImpl);
  if (typeof opts.onChunk !== 'function' || opts.json || opts.imageBase64) {
    return oneShot();
  }
  let streamedChars = 0;
  const countingOpts = {
    ...opts,
    onChunk: (delta) => { streamedChars += delta.length; opts.onChunk(delta); },
  };
  try {
    if (settings.provider === 'claude') return await streamClaude(settings, countingOpts, fetchImpl);
    if (settings.provider === 'openai') return await streamOpenAi(settings, countingOpts, fetchImpl);
    return await streamGemini(settings, countingOpts, fetchImpl);
  } catch (err) {
    // Endpoint does not stream and nothing was shown yet: one
    // plain retry, whose answer is emitted as a single chunk so
    // the bubble still fills in. Anything else is a real error.
    if (!err || !err.streamFallback || streamedChars > 0) throw err;
    const out = await oneShot();
    opts.onChunk(out.text);
    return out;
  }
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
  return { text: out.text, model: out.model, provider: out.provider };
}

/* b1. Summary of a page or a whole notebook (text supplied by renderer:
   text boxes + previously recognized handwriting). */
async function summarize(baseDir, input, opts) {
  input = input || {};
  const text = requireText(input.text, 'summarizing');
  const scope = input.scope === 'page' ? 'page'
    : input.scope === 'range' ? 'selected pages' : 'notebook';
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
  return { text: out.text, model: out.model, provider: out.provider };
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
  return { text: out.text, model: out.model, provider: out.provider };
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
    throw new Error('The AI returned flashcards in an unexpected format. Try generating again.');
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
    throw new Error('The AI could not make flashcards from this text. Try a page with more content.');
  }
  return { cards, quiz };
}

async function makeFlashcards(baseDir, input, opts) {
  input = input || {};
  const text = requireText(input.text, 'making flashcards');
  const scope = input.scope === 'page' ? 'page'
    : input.scope === 'range' ? 'selection of pages' : 'notebook';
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
  return { cards: parsed.cards, quiz: parsed.quiz, model: out.model, provider: out.provider };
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
  const scope = input.scope === 'page' ? 'page'
    : input.scope === 'range' ? 'selected pages' : 'notebook';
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
  MODELS, PROVIDERS, NOT_SET_UP_MESSAGE, ANTHROPIC_VERSION,
  getAiStatus, setAiKey, setAiSettings, resolveAiSettings,
  generate, recognizeHandwriting, summarize, chatAboutNotebook, makeFlashcards,
  adviseStudy, sanitizeAdvisorContext,
  parseFlashcards, makeMindMap, parseMindMap,
  _internals: { parseConfigText, candidateConfigFiles, normalizeEndpoint, normalizeModel, redact },
};
