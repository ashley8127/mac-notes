/* MacNotes wellness layer (main process, Node) — achievements + mood diary.
 *
 * Local-first, one file: <userData>/wellness.json
 *   {
 *     activity: { "yyyy-mm-dd": { study, pages: [pageId...],
 *                                 flashcards, timerMinutes } },
 *     pageIds: [every page id ever worked on],
 *     mood: { "yyyy-mm-dd": { score: 1..5, note, updatedAt } },
 *     unlocked: { badgeId: isoDate },
 *     badgeSeen: [badgeId...] (unlocked badges already viewed in the
 *       room; absent in pre-0.7.11 files = seed from unlocked, so old
 *       badges never all turn NEW on upgrade),
 *     moodPromptDismissed: "yyyy-mm-dd" | null,
 *     decor: { stored: [decorId...] (unlocked but hidden from room;
 *                badge stays unlocked), glow: {decorId: bool},
 *                plants: {decorId: {lastWatered, growth}},
 *                wallArt: "decor/wall-art.png" | null (photo file
 *                under userData, chosen by the owner) }
 *   }
 *
 * Activity is fed by the renderer (notebook opened / page saved /
 * flashcard reviewed / focus timer finished). Other features can feed
 * the same recordActivity() entry point — e.g. a future focus-timer
 * module only has to call recordActivity(baseDir, 'timer', minutes).
 * Badges unlock pixel-room decorations (see renderer/pixel-home.js);
 * the renderer is told the unlocked decoration ids, never raw history
 * it does not need. Mood data never leaves this Mac. */
const fs = require('fs');
const path = require('path');

const MOODS = [
  { score: 1, face: 'mood1', label: 'Rough', color: '#B7A6D9' },
  { score: 2, face: 'mood2', label: 'Low', color: '#A8C3E8' },
  { score: 3, face: 'mood3', label: 'Okay', color: '#F5E2AC' },
  { score: 4, face: 'mood4', label: 'Good', color: '#A8DFCF' },
  { score: 5, face: 'mood5', label: 'Great', color: '#F3C6D3' },
];

/* metric: key into computeStats(); target: value that unlocks it.
   decor: pixel-room item id drawn by pixel-home.js once unlocked. */
const BADGES = [
  { id: 'first-steps', icon: 'sprout', name: 'First Steps', metric: 'studyDays', target: 1,
    unit: 'study day', decor: 'sprout', decorName: 'a sprout by the whiteboard' },
  { id: 'streak-3', icon: 'flame', name: 'Warming Up', metric: 'longestStreak', target: 3,
    unit: 'day streak', decor: 'star-rug', decorName: 'stars on the rug' },
  { id: 'streak-7', icon: 'sprout', name: 'One Cozy Week', metric: 'longestStreak', target: 7,
    unit: 'day streak', decor: 'monstera', decorName: 'a monstera plant' },
  { id: 'streak-30', icon: 'lantern', name: 'Thirty Days of Glow', metric: 'longestStreak', target: 30,
    unit: 'day streak', decor: 'window-garland', decorName: 'a garland round the window' },
  { id: 'pages-10', icon: 'paper', name: 'Ten Pages In', metric: 'pages', target: 10,
    unit: 'pages', decor: 'wall-art', decorName: 'a framed picture' },
  { id: 'pages-50', icon: 'book', name: 'Page Turner', metric: 'pages', target: 50,
    unit: 'pages', decor: 'book-stack', decorName: 'a floor book stack' },
  { id: 'pages-200', icon: 'trophy', name: 'Two Hundred Pages', metric: 'pages', target: 200,
    unit: 'pages', decor: 'trophy', decorName: 'a trophy on the table' },
  { id: 'cards-25', icon: 'cards', name: 'Card Sharp', metric: 'flashcards', target: 25,
    unit: 'flashcards reviewed', decor: 'cat-toy', decorName: 'a yarn ball for the cat' },
  { id: 'cards-100', icon: 'star', name: 'Memory Star', metric: 'flashcards', target: 100,
    unit: 'flashcards reviewed', decor: 'star-cushion', decorName: 'a star cushion' },
  { id: 'timer-1h', icon: 'timer', name: 'First Focus Hour', metric: 'timerMinutes', target: 60,
    unit: 'focus minutes', decor: 'pink-lamp-shade', decorName: 'a pink lamp shade' },
  { id: 'timer-5h', icon: 'sprout', name: 'Deep Focus', metric: 'timerMinutes', target: 300,
    unit: 'focus minutes', decor: 'hanging-plant', decorName: 'a hanging plant' },
  { id: 'timer-20h', icon: 'sparkles', name: 'Focus Firefly', metric: 'timerMinutes', target: 1200,
    unit: 'focus minutes', decor: 'fairy-lights', decorName: 'fairy lights over the shelves' },
  { id: 'mood-7', icon: 'heart', name: 'Checking In', metric: 'moodDays', target: 7,
    unit: 'mood check-ins', decor: 'sun-catcher', decorName: 'a rainbow sun-catcher' },
];

const DECOR_IDS = BADGES.map((b) => b.decor);
const GLOW_DECOR = ['pink-lamp-shade', 'fairy-lights', 'window-garland', 'sun-catcher'];
const PLANT_DECOR = ['sprout', 'monstera', 'hanging-plant'];
/* Glow defaults keep the pre-1.1 look: fairy lights twinkle and the
   lamp shade glows; garland/sun-catcher start unlit. */
const GLOW_DEFAULTS = { 'pink-lamp-shade': true, 'fairy-lights': true,
  'window-garland': false, 'sun-catcher': false };

function wellnessFile(baseDir) { return path.join(baseDir, 'wellness.json'); }

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch { return fallback; }
}

function writeJsonAtomic(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp-' + process.pid;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
  fs.renameSync(tmp, file);
}

function emptyData() {
  return { activity: {}, pageIds: [], mood: {}, unlocked: {}, badgeSeen: [],
    moodPromptDismissed: null,
    decor: { stored: [], glow: {}, plants: {}, wallArt: null } };
}

/* Seed badgeSeen for files written before it existed: every badge
   already unlocked then counts as seen. Returns true when seeded
   (caller must persist, or a later restart would re-seed and clear
   genuinely unseen badges). Must run BEFORE evaluateBadges stamps
   new unlocks, so those stay unseen. */
function ensureBadgeSeen(data) {
  if (Array.isArray(data.badgeSeen)) return false;
  data.badgeSeen = Object.keys(data.unlocked || {});
  return true;
}

function readData(baseDir) {
  const data = readJson(wellnessFile(baseDir), null);
  if (!data || typeof data !== 'object') return emptyData();
  return {
    activity: data.activity && typeof data.activity === 'object' ? data.activity : {},
    pageIds: Array.isArray(data.pageIds) ? data.pageIds.filter((x) => typeof x === 'string') : [],
    mood: data.mood && typeof data.mood === 'object' ? data.mood : {},
    unlocked: data.unlocked && typeof data.unlocked === 'object' ? data.unlocked : {},
    badgeSeen: Array.isArray(data.badgeSeen)
      ? data.badgeSeen.filter((x) => typeof x === 'string') : null,
    moodPromptDismissed: typeof data.moodPromptDismissed === 'string' ? data.moodPromptDismissed : null,
    decor: normalizeDecor(data.decor),
  };
}

function normalizeDecor(raw) {
  const d = raw && typeof raw === 'object' ? raw : {};
  const plants = {};
  if (d.plants && typeof d.plants === 'object') {
    for (const id of PLANT_DECOR) {
      const pl = d.plants[id];
      if (pl && typeof pl === 'object') {
        plants[id] = {
          lastWatered: /^\d{4}-\d{2}-\d{2}$/.test(String(pl.lastWatered || ''))
            ? String(pl.lastWatered) : null,
          growth: Math.max(0, Math.min(999, Math.floor(Number(pl.growth) || 0))),
        };
      }
    }
  }
  const glow = {};
  if (d.glow && typeof d.glow === 'object') {
    for (const id of GLOW_DECOR) if (typeof d.glow[id] === 'boolean') glow[id] = d.glow[id];
  }
  return {
    stored: Array.isArray(d.stored)
      ? [...new Set(d.stored.filter((x) => DECOR_IDS.includes(x)))] : [],
    glow, plants,
    wallArt: typeof d.wallArt === 'string' && /^decor\/wall-art\.(png|jpg|webp|gif)$/.test(d.wallArt)
      ? d.wallArt : null,
  };
}

function checkDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) {
    throw new Error('Invalid date (needs yyyy-mm-dd): ' + date);
  }
  const [y, m, d] = String(date).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new Error('Invalid date (needs yyyy-mm-dd): ' + date);
  }
  return String(date);
}

function todayKey(now) {
  const d = now instanceof Date ? now : new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}

function shiftDate(key, days) {
  const [y, m, d] = key.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  const pad = (n) => String(n).padStart(2, '0');
  return dt.getUTCFullYear() + '-' + pad(dt.getUTCMonth() + 1) + '-' + pad(dt.getUTCDate());
}

/* Streaks over study days. Current streak counts back from today, or
   from yesterday when today has no study yet (the day is not over). */
function streaks(studyDaySet, today) {
  let longest = 0;
  for (const day of studyDaySet) {
    if (studyDaySet.has(shiftDate(day, -1))) continue; // not a run start
    let len = 0;
    let cursor = day;
    while (studyDaySet.has(cursor)) { len++; cursor = shiftDate(cursor, 1); }
    if (len > longest) longest = len;
  }
  let current = 0;
  let cursor = studyDaySet.has(today) ? today : shiftDate(today, -1);
  while (studyDaySet.has(cursor)) { current++; cursor = shiftDate(cursor, -1); }
  return { current, longest };
}

function computeStats(data, today) {
  const studyDays = new Set();
  let flashcards = 0;
  let timerMinutes = 0;
  for (const [day, entry] of Object.entries(data.activity)) {
    if (!entry || typeof entry !== 'object') continue;
    if (entry.study) studyDays.add(day);
    flashcards += Math.max(0, Number(entry.flashcards) || 0);
    timerMinutes += Math.max(0, Number(entry.timerMinutes) || 0);
  }
  const s = streaks(studyDays, today);
  return {
    studyDays: studyDays.size,
    currentStreak: s.current,
    longestStreak: s.longest,
    pages: new Set(data.pageIds).size,
    flashcards: Math.round(flashcards),
    timerMinutes: Math.round(timerMinutes),
    timerHours: Math.round((timerMinutes / 60) * 10) / 10,
    moodDays: Object.keys(data.mood).length,
  };
}

/* Evaluate badges against stats; stamp newly unlocked ones into
   data.unlocked (caller persists). Returns {badges, newlyUnlocked}. */
function evaluateBadges(data, stats, nowIso) {
  const newlyUnlocked = [];
  const badges = BADGES.map((b) => {
    const value = Math.max(0, Number(stats[b.metric]) || 0);
    const unlocked = value >= b.target;
    if (unlocked && !data.unlocked[b.id]) {
      data.unlocked[b.id] = nowIso;
      newlyUnlocked.push(b.id);
    }
    return {
      ...b,
      value: Math.min(value, b.target),
      rawValue: value,
      progress: Math.min(1, value / b.target),
      unlocked,
      unseen: unlocked && (Array.isArray(data.badgeSeen)
        ? !data.badgeSeen.includes(b.id) : newlyUnlocked.includes(b.id)),
      unlockedAt: data.unlocked[b.id] || null,
    };
  });
  return { badges, newlyUnlocked };
}

function wallArtDataUrl(baseDir, data) {
  if (!baseDir || !data.decor || !data.decor.wallArt) return null;
  try {
    const file = path.join(baseDir, data.decor.wallArt);
    const buf = fs.readFileSync(file);
    if (!buf.length || buf.length > 12 * 1024 * 1024) return null;
    const ext = data.decor.wallArt.split('.').pop();
    const mime = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' }[ext];
    return 'data:' + mime + ';base64,' + buf.toString('base64');
  } catch { return null; }
}

function summary(baseDir, data, today) {
  const badgeSeenSeeded = ensureBadgeSeen(data);
  if (!data.decor) data.decor = normalizeDecor(null);
  const stats = computeStats(data, today);
  const { badges, newlyUnlocked } = evaluateBadges(data, stats, new Date().toISOString());
  badges.forEach((b) => { b.stored = b.unlocked && data.decor.stored.includes(b.decor); });
  const glow = {};
  for (const id of GLOW_DECOR) {
    glow[id] = typeof data.decor.glow[id] === 'boolean' ? data.decor.glow[id] : !!GLOW_DEFAULTS[id];
  }
  return {
    today,
    stats,
    badges,
    newlyUnlocked,
    unseenBadges: badges.filter((b) => b.unseen).map((b) => b.id),
    badgeSeenSeeded,
    decorations: badges.filter((b) => b.unlocked && !b.stored).map((b) => b.decor),
    decorState: {
      stored: [...data.decor.stored], glow,
      plants: JSON.parse(JSON.stringify(data.decor.plants)),
      wallArt: wallArtDataUrl(baseDir, data),
    },
    moodToday: data.mood[today] || null,
    moodPromptDismissed: data.moodPromptDismissed === today,
    moods: MOODS,
  };
}

function getSummary(baseDir, opts) {
  const today = checkDate((opts && opts.today) || todayKey());
  const data = readData(baseDir);
  const out = summary(baseDir, data, today);
  if (out.newlyUnlocked.length || out.badgeSeenSeeded) writeJsonAtomic(wellnessFile(baseDir), data);
  return out;
}

/* kind: 'study' | 'page' (value = pageId) | 'flashcard' (value = count)
 *     | 'timer' (value = minutes)
 * Every kind also marks the day as a study day. */
function recordActivity(baseDir, kind, value, opts) {
  const today = checkDate((opts && opts.today) || todayKey());
  const data = readData(baseDir);
  const entry = data.activity[today] && typeof data.activity[today] === 'object'
    ? data.activity[today] : { study: false, pages: [], flashcards: 0, timerMinutes: 0 };
  entry.pages = Array.isArray(entry.pages) ? entry.pages : [];
  entry.flashcards = Math.max(0, Number(entry.flashcards) || 0);
  entry.timerMinutes = Math.max(0, Number(entry.timerMinutes) || 0);

  if (kind === 'study') {
    // just the study-day mark below
  } else if (kind === 'page') {
    const pageId = String(value || '').trim();
    if (!pageId) throw new Error('Page activity needs a page id');
    if (!entry.pages.includes(pageId)) entry.pages.push(pageId);
    if (!data.pageIds.includes(pageId)) data.pageIds.push(pageId);
  } else if (kind === 'flashcard') {
    const n = Number(value == null ? 1 : value);
    if (!isFinite(n) || n <= 0 || n > 500) throw new Error('Invalid flashcard count: ' + value);
    entry.flashcards += Math.round(n);
  } else if (kind === 'timer') {
    const minutes = Number(value);
    if (!isFinite(minutes) || minutes <= 0 || minutes > 24 * 60) {
      throw new Error('Invalid timer minutes: ' + value);
    }
    entry.timerMinutes += Math.round(minutes * 10) / 10;
  } else {
    throw new Error('Unknown activity kind: ' + kind);
  }
  entry.study = true;
  data.activity[today] = entry;
  const out = summary(baseDir, data, today);
  writeJsonAtomic(wellnessFile(baseDir), data);
  return out;
}

/* ---------------- mood diary ---------------- */

function checkScore(score) {
  const n = Number(score);
  if (!Number.isInteger(n) || n < 1 || n > 5) {
    throw new Error('Mood score must be a whole number from 1 to 5');
  }
  return n;
}

function setMood(baseDir, date, score, note, opts) {
  const day = checkDate(date);
  const data = readData(baseDir);
  if (score == null || score === 0) {
    delete data.mood[day];
  } else {
    data.mood[day] = {
      score: checkScore(score),
      note: String(note == null ? '' : note).trim().slice(0, 500),
      updatedAt: new Date().toISOString(),
    };
  }
  const today = checkDate((opts && opts.today) || todayKey());
  const out = summary(baseDir, data, today);
  writeJsonAtomic(wellnessFile(baseDir), data);
  return { ...out, mood: data.mood[day] || null, date: day };
}

function getMoodMonth(baseDir, yyyyMm) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(yyyyMm || ''))) {
    throw new Error('Invalid month (needs yyyy-mm): ' + yyyyMm);
  }
  const data = readData(baseDir);
  const entries = Object.entries(data.mood)
    .filter(([day]) => day.startsWith(String(yyyyMm)))
    .map(([date, m]) => ({ date, score: m.score, note: m.note || '' }))
    .sort((a, b) => a.date.localeCompare(b.date));
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  entries.forEach((e) => { if (counts[e.score] != null) counts[e.score]++; });
  const average = entries.length
    ? Math.round((entries.reduce((sum, e) => sum + e.score, 0) / entries.length) * 10) / 10
    : null;
  return { month: String(yyyyMm), entries, counts, average, moods: MOODS };
}

/* Mark one badge viewed (its decor was shown in the room); other
   unseen badges stay unseen. Returns a fresh summary. */
function markBadgeSeen(baseDir, badgeId, opts) {
  const id = String(badgeId || '');
  if (!BADGES.some((b) => b.id === id)) throw new Error('Unknown badge: ' + badgeId);
  const today = checkDate((opts && opts.today) || todayKey());
  const data = readData(baseDir);
  ensureBadgeSeen(data);
  if (!data.badgeSeen.includes(id)) data.badgeSeen.push(id);
  const out = summary(baseDir, data, today);
  writeJsonAtomic(wellnessFile(baseDir), data);
  return out;
}

function dismissMoodPrompt(baseDir, opts) {
  const today = checkDate((opts && opts.today) || todayKey());
  const data = readData(baseDir);
  ensureBadgeSeen(data);
  data.moodPromptDismissed = today;
  writeJsonAtomic(wellnessFile(baseDir), data);
  return { ok: true, moodPromptDismissed: true, today };
}

/* ---------------- achievement decor (1.1) ---------------- */

function checkDecor(decorId, allowed) {
  const id = String(decorId || '');
  if (!(allowed || DECOR_IDS).includes(id)) throw new Error('Unknown decoration: ' + decorId);
  return id;
}

/* Place/Store one unlocked decor. Storing only hides it from the
   room; the badge (data.unlocked) is never touched. */
function setDecorStored(baseDir, decorId, stored, opts) {
  const id = checkDecor(decorId);
  const today = checkDate((opts && opts.today) || todayKey());
  const data = readData(baseDir);
  const badge = BADGES.find((b) => b.decor === id);
  const stats = computeStats(data, today);
  if (Math.max(0, Number(stats[badge.metric]) || 0) < badge.target && !data.unlocked[badge.id]) {
    throw new Error('That decoration is not unlocked yet');
  }
  data.decor.stored = stored
    ? [...new Set([...data.decor.stored, id])]
    : data.decor.stored.filter((x) => x !== id);
  const out = summary(baseDir, data, today);
  writeJsonAtomic(wellnessFile(baseDir), data);
  return out;
}

function toggleDecorGlow(baseDir, decorId, opts) {
  const id = checkDecor(decorId, GLOW_DECOR);
  const today = checkDate((opts && opts.today) || todayKey());
  const data = readData(baseDir);
  const current = typeof data.decor.glow[id] === 'boolean'
    ? data.decor.glow[id] : !!GLOW_DEFAULTS[id];
  data.decor.glow[id] = !current;
  const out = summary(baseDir, data, today);
  writeJsonAtomic(wellnessFile(baseDir), data);
  return { ...out, glowOn: data.decor.glow[id] };
}

/* Water a plant: growth counts distinct watering days (stage caps
   in the renderer); watering twice in a day changes nothing. */
function waterPlant(baseDir, decorId, opts) {
  const id = checkDecor(decorId, PLANT_DECOR);
  const today = checkDate((opts && opts.today) || todayKey());
  const data = readData(baseDir);
  const plant = data.decor.plants[id] || { lastWatered: null, growth: 0 };
  const alreadyToday = plant.lastWatered === today;
  if (!alreadyToday) { plant.lastWatered = today; plant.growth += 1; }
  data.decor.plants[id] = plant;
  const out = summary(baseDir, data, today);
  writeJsonAtomic(wellnessFile(baseDir), data);
  return { ...out, watered: { decor: id, growth: plant.growth,
    stage: Math.min(3, plant.growth), alreadyToday } };
}

/* Owner's own photo for the framed wall art: saved as a file under
   <userData>/decor/ (survives updates like other user data). */
function setWallArt(baseDir, dataUrl, opts) {
  const m = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/
    .exec(String(dataUrl || ''));
  if (!m) throw new Error('Please choose a PNG, JPG, WebP or GIF picture');
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length) throw new Error('That picture could not be read');
  if (buf.length > 12 * 1024 * 1024) throw new Error('That picture is too large (over 12 MB)');
  const ext = m[1] === 'jpeg' ? 'jpg' : m[1];
  const today = checkDate((opts && opts.today) || todayKey());
  const data = readData(baseDir);
  const dir = path.join(baseDir, 'decor');
  fs.mkdirSync(dir, { recursive: true });
  const rel = 'decor/wall-art.' + ext;
  const tmp = path.join(dir, '.wall-art.tmp-' + process.pid);
  fs.writeFileSync(tmp, buf);
  fs.renameSync(tmp, path.join(baseDir, rel));
  if (data.decor.wallArt && data.decor.wallArt !== rel) {
    try { fs.unlinkSync(path.join(baseDir, data.decor.wallArt)); } catch { /* already gone */ }
  }
  data.decor.wallArt = rel;
  const out = summary(baseDir, data, today);
  writeJsonAtomic(wellnessFile(baseDir), data);
  return out;
}

function clearWallArt(baseDir, opts) {
  const today = checkDate((opts && opts.today) || todayKey());
  const data = readData(baseDir);
  if (data.decor.wallArt) {
    try { fs.unlinkSync(path.join(baseDir, data.decor.wallArt)); } catch { /* already gone */ }
  }
  data.decor.wallArt = null;
  const out = summary(baseDir, data, today);
  writeJsonAtomic(wellnessFile(baseDir), data);
  return out;
}

module.exports = {
  MOODS, BADGES,
  getSummary, recordActivity, markBadgeSeen,
  setMood, getMoodMonth, dismissMoodPrompt,
  setDecorStored, toggleDecorGlow, waterPlant, setWallArt, clearWallArt,
  DECOR_IDS, GLOW_DECOR, PLANT_DECOR,
  computeStats, evaluateBadges, streaks, todayKey, shiftDate,
};
