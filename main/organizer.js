/* CozyInk organizer layer (main process, Node).
   Home zones beyond bookcases, all local-first under baseDir
   (app.getPath('userData') = ~/Library/Application Support/mac-notes):
     calendar/<yyyy-mm-dd>.json  {date, text, updatedAt}
     calendar/events.json        [{id, title, date, start, end, createdAt}]
     whiteboard.json             Mind map board (ex-whiteboard, same file so old
                                ink/texts/images survive): {strokes, texts,
                                images, nodes, edges, camera:{x,y,zoom}, updatedAt}
     reminders.json              {reminders: [{id, text, due, done, createdAt, notifiedAt}]}
     pinboard.json               {notes: [{id, text, color, x, y, w, h, strokes, image, createdAt}], updatedAt}
     study.json prefs.subjects   [{name, color, weeklyGoalAchieved, weeklyGoalWeekKey}]
     exams.json                  {exams: [{id, name, date, createdAt}]}  (desk-calendar countdown)
     study.json                  {sessions, flashcardSets, prefs}        (coffee-cup stats + timer)
     goals.json                  {goals: [{id, title, target, progress, unit, color, x, y, createdAt, achievedAt}]}
     timetable.json              {blocks: [{id, title, day, start, end, color, reminderId, createdAt}]}
     study.json                  {sets: [{id, title, source, cards, quiz, createdAt}],
                                  attempts: [{id, title, source, correct, total, percent, ...}]}
   All functions are synchronous and throw Errors with clear messages. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const Activity = require('./activity.js');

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

function nowIso() { return new Date().toISOString(); }

/* ---------------- Calendar ---------------- */

function checkDate(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) throw new Error('Invalid date (needs yyyy-mm-dd): ' + date);
  return String(date);
}

function dayNoteFile(baseDir, date) { return path.join(baseDir, 'calendar', date + '.json'); }

function getDayNote(baseDir, date) {
  checkDate(date);
  const note = readJson(dayNoteFile(baseDir, date), null);
  return note || { date, text: '' };
}

function saveDayNote(baseDir, date, text) {
  checkDate(date);
  const clean = String(text == null ? '' : text).trim();
  const file = dayNoteFile(baseDir, date);
  if (!clean) {
    fs.rmSync(file, { force: true });
    return { date, text: '' };
  }
  const note = { date, text: clean, updatedAt: nowIso() };
  writeJsonAtomic(file, note);
  return note;
}

function listMonthNotes(baseDir, yyyyMm) {
  if (!/^\d{4}-\d{2}$/.test(String(yyyyMm || ''))) throw new Error('Invalid month (needs yyyy-mm): ' + yyyyMm);
  const dir = path.join(baseDir, 'calendar');
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.startsWith(yyyyMm + '-') || !name.endsWith('.json')) continue;
    const note = readJson(path.join(dir, name), null);
    if (note && note.date) out.push({ date: note.date, text: note.text || '' });
  }
  out.sort((a, b) => a.date.localeCompare(b.date));
  return out;
}

/* ---------------- Calendar events ---------------- */

function eventsFile(baseDir) { return path.join(baseDir, 'calendar', 'events.json'); }

function readEvents(baseDir) {
  const data = readJson(eventsFile(baseDir), null);
  if (Array.isArray(data)) return data;
  if (data && Array.isArray(data.events)) return data.events; // tolerate wrapped shape
  return [];
}

function writeEvents(baseDir, list) { writeJsonAtomic(eventsFile(baseDir), list); }

function checkEventDate(date) {
  checkDate(date);
  const [y, m, d] = String(date).split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) {
    throw new Error('Invalid date (needs yyyy-mm-dd): ' + date);
  }
  return String(date);
}

function checkEventTime(time, field) {
  if (time == null) return null;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(time))) {
    throw new Error('Invalid ' + field + ' time (needs HH:MM): ' + time);
  }
  return String(time);
}

function checkEventTitle(title) {
  const clean = String(title == null ? '' : title).trim();
  if (!clean) throw new Error('Event needs a title');
  return clean;
}

function listEvents(baseDir, yyyyMm) {
  if (!/^\d{4}-\d{2}$/.test(String(yyyyMm || ''))) throw new Error('Invalid month (needs yyyy-mm): ' + yyyyMm);
  return readEvents(baseDir)
    .filter((ev) => ev && typeof ev.date === 'string' && ev.date.startsWith(String(yyyyMm)))
    .sort((a, b) =>
      a.date.localeCompare(b.date) ||
      String(a.start || '').localeCompare(String(b.start || '')) ||
      String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

function addEvent(baseDir, event) {
  event = event || {};
  const ev = {
    id: crypto.randomUUID(),
    title: checkEventTitle(event.title),
    date: checkEventDate(event.date),
    start: checkEventTime(event.start, 'start'),
    end: checkEventTime(event.end, 'end'),
    createdAt: nowIso(),
  };
  const list = readEvents(baseDir);
  list.push(ev);
  writeEvents(baseDir, list);
  return ev;
}

function updateEvent(baseDir, id, patch) {
  const list = readEvents(baseDir);
  const ev = list.find((x) => x.id === id);
  if (!ev) throw new Error('Event not found: ' + id);
  patch = patch || {};
  if ('title' in patch) ev.title = checkEventTitle(patch.title);
  if ('date' in patch) ev.date = checkEventDate(patch.date);
  if ('start' in patch) ev.start = checkEventTime(patch.start, 'start');
  if ('end' in patch) ev.end = checkEventTime(patch.end, 'end');
  writeEvents(baseDir, list);
  return ev;
}

function deleteEvent(baseDir, id) {
  const list = readEvents(baseDir);
  if (!list.some((x) => x.id === id)) throw new Error('Event not found: ' + id);
  writeEvents(baseDir, list.filter((x) => x.id !== id));
  return { ok: true };
}

/* ---------------- Whiteboard ---------------- */

function whiteboardFile(baseDir) { return path.join(baseDir, 'whiteboard.json'); }

/* Infinite-canvas camera; old whiteboard.json files have none. */
function normalizeCamera(camera) {
  const c = camera && typeof camera === 'object' ? camera : {};
  const zoom = Number(c.zoom);
  return {
    x: isFinite(Number(c.x)) ? Number(c.x) : 0,
    y: isFinite(Number(c.y)) ? Number(c.y) : 0,
    zoom: isFinite(zoom) && zoom > 0 ? zoom : 1,
  };
}

/* Mind map board nodes/edges (1.5 Issue 8). Old whiteboard files have
   neither: they load as empty arrays while strokes/texts/images pass
   through untouched — upgrading never deletes the old board. Edges
   whose endpoints are gone (or self-loops/duplicates) are dropped. */
function normalizeBoardGraph(data) {
  const nodes = (Array.isArray(data.nodes) ? data.nodes : [])
    .filter((n) => n && typeof n === 'object' && n.id);
  const ids = new Set(nodes.map((n) => String(n.id)));
  const seen = new Set();
  const edges = [];
  (Array.isArray(data.edges) ? data.edges : []).forEach((e) => {
    if (!e || !ids.has(String(e.from)) || !ids.has(String(e.to))) return;
    if (String(e.from) === String(e.to)) return;
    const key = [String(e.from), String(e.to)].sort().join('|');
    if (seen.has(key)) return;
    seen.add(key);
    edges.push(e);
  });
  return { nodes, edges };
}

function getWhiteboard(baseDir) {
  const data = readJson(whiteboardFile(baseDir), null);
  if (!data) return { strokes: [], texts: [], images: [], nodes: [], edges: [], camera: { x: 0, y: 0, zoom: 1 }, updatedAt: null };
  return {
    ...data, // no field stripping: keep anything the frontend stored
    strokes: Array.isArray(data.strokes) ? data.strokes : [],
    texts: Array.isArray(data.texts) ? data.texts : [],
    images: Array.isArray(data.images) ? data.images : [],
    ...normalizeBoardGraph(data),
    camera: normalizeCamera(data.camera),
    updatedAt: data.updatedAt || null,
  };
}

function saveWhiteboard(baseDir, data) {
  if (!data || typeof data !== 'object') throw new Error('Invalid whiteboard data');
  const clean = {
    ...data, // no field stripping: persist camera and any extra fields
    strokes: Array.isArray(data.strokes) ? data.strokes : [],
    texts: Array.isArray(data.texts) ? data.texts : [],
    images: Array.isArray(data.images) ? data.images : [],
    ...normalizeBoardGraph(data),
    camera: normalizeCamera(data.camera),
    updatedAt: nowIso(),
  };
  writeJsonAtomic(whiteboardFile(baseDir), clean);
  return clean;
}

/* ---------------- Reminders ---------------- */

function remindersFile(baseDir) { return path.join(baseDir, 'reminders.json'); }

function readReminders(baseDir) {
  const data = readJson(remindersFile(baseDir), null);
  return data && Array.isArray(data.reminders) ? data.reminders : [];
}

function writeReminders(baseDir, list) {
  writeJsonAtomic(remindersFile(baseDir), { reminders: list });
}

function listReminders(baseDir) {
  const list = readReminders(baseDir);
  const undone = list.filter((r) => !r.done).sort((a, b) => {
    if (!a.due && !b.due) return 0;
    if (!a.due) return 1;
    if (!b.due) return -1;
    return String(a.due).localeCompare(String(b.due));
  });
  const done = list.filter((r) => r.done).sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  return [...undone, ...done];
}

function addReminder(baseDir, text, due) {
  const clean = String(text == null ? '' : text).trim();
  if (!clean) throw new Error('Reminder needs some text');
  const list = readReminders(baseDir);
  const r = { id: crypto.randomUUID(), text: clean, due: due || null, done: false, createdAt: nowIso(), notifiedAt: null };
  list.push(r);
  writeReminders(baseDir, list);
  return r;
}

function toggleReminder(baseDir, id, done) {
  const list = readReminders(baseDir);
  const r = list.find((x) => x.id === id);
  if (!r) throw new Error('Reminder not found: ' + id);
  r.done = !!done;
  writeReminders(baseDir, list);
  return r;
}

function deleteReminder(baseDir, id) {
  const list = readReminders(baseDir);
  if (!list.some((x) => x.id === id)) throw new Error('Reminder not found: ' + id);
  writeReminders(baseDir, list.filter((x) => x.id !== id));
  return { ok: true };
}

/* Persist that the due-time notification already fired, so main.js
   never fires it twice (across restarts, timers and the 60s poll). */
function markReminderNotified(baseDir, id) {
  const list = readReminders(baseDir);
  const r = list.find((x) => x.id === id);
  if (!r) throw new Error('Reminder not found: ' + id);
  r.notifiedAt = nowIso();
  writeReminders(baseDir, list);
  return r;
}

/* ---------------- Pinboard (sticky notes) ---------------- */

function pinboardFile(baseDir) { return path.join(baseDir, 'pinboard.json'); }

/* Pinned pictures sit on white (polaroid-style) paper. Older boards stored
   them on yellow (#ffd43b); normalize on read/save so they display white
   everywhere without a destructive migration of the stored file. Text
   sticky notes keep whatever colour they were given. */
const PIN_PICTURE_COLOR = '#FFFFFF';
function isPinPicture(note) {
  return !!(note && note.image && typeof note.image.dataUrl === 'string' && note.image.dataUrl);
}
function pinNoteColor(note) {
  if (isPinPicture(note)) return PIN_PICTURE_COLOR;
  return String((note && note.color) || '#ffd43b');
}

/* Resizable notes (1.2): w/h are optional — notes saved before resizing
   have neither and keep the default CSS size (176x150, height free to
   grow with content). Once resized, w/h persist, clamped to a sane
   range so a corrupt payload cannot make a note unusable. */
const PIN_NOTE_MIN_W = 110, PIN_NOTE_MAX_W = 420;
const PIN_NOTE_MIN_H = 90, PIN_NOTE_MAX_H = 380;
function cleanPinNoteSize(value, min, max) {
  if (value == null || value === '' || typeof value === 'boolean') return null;
  const n = Math.round(Number(value));
  if (!isFinite(n)) return null;
  return Math.max(min, Math.min(max, n));
}
function cleanPinNoteDims(note) {
  const out = { ...note };
  const w = cleanPinNoteSize(note && note.w, PIN_NOTE_MIN_W, PIN_NOTE_MAX_W);
  const h = cleanPinNoteSize(note && note.h, PIN_NOTE_MIN_H, PIN_NOTE_MAX_H);
  if (w == null) delete out.w; else out.w = w;
  if (h == null) delete out.h; else out.h = h;
  return out;
}

function getPinboard(baseDir) {
  const data = readJson(pinboardFile(baseDir), null);
  if (!data) return { notes: [], updatedAt: null };
  return {
    notes: (Array.isArray(data.notes) ? data.notes : []).map((n) =>
      (n && typeof n === 'object'
        ? cleanPinNoteDims({ ...n, color: pinNoteColor(n) }) : n)),
    updatedAt: data.updatedAt || null,
  };
}

const MAX_PIN_IMAGE_BYTES = 5 * 1024 * 1024; // ~5MB dataUrl cap

function checkPinImage(image) {
  if (image == null) return null;
  if (typeof image !== 'object' || typeof image.dataUrl !== 'string' || !image.dataUrl) {
    throw new Error('Invalid pinned image (needs {dataUrl})');
  }
  if (image.dataUrl.length > MAX_PIN_IMAGE_BYTES) throw new Error('Pinned image is too large (max ~5MB)');
  return { ...image };
}

function savePinboard(baseDir, data) {
  if (!data || typeof data !== 'object') throw new Error('Invalid pinboard data');
  const notes = (Array.isArray(data.notes) ? data.notes : []).map((n) => {
    /* Spread first: strokes/image (and any extra fields) survive a
       whole-board save; old notes without them round-trip unchanged. */
    const note = {
      ...n,
      id: n.id || crypto.randomUUID(),
      text: String(n.text == null ? '' : n.text),
      color: pinNoteColor(n),
      x: Number(n.x) || 0,
      y: Number(n.y) || 0,
    };
    const dims = cleanPinNoteDims(note);
    if ('w' in dims) note.w = dims.w; else delete note.w;
    if ('h' in dims) note.h = dims.h; else delete note.h;
    if ('strokes' in n) note.strokes = Array.isArray(n.strokes) ? n.strokes : [];
    if ('image' in n) note.image = checkPinImage(n.image);
    note.createdAt = n.createdAt || nowIso();
    return note;
  });
  const clean = { notes, updatedAt: nowIso() };
  writeJsonAtomic(pinboardFile(baseDir), clean);
  return clean;
}

function addPinNote(baseDir, text, color, x, y) {
  const clean = String(text == null ? '' : text).trim();
  if (!clean) throw new Error('Sticky note needs some text');
  const board = getPinboard(baseDir);
  const note = {
    id: crypto.randomUUID(), text: clean, color: String(color || '#ffd43b'),
    x: Number(x) || 0, y: Number(y) || 0, strokes: [], image: null, createdAt: nowIso(),
  };
  board.notes.push(note);
  savePinboard(baseDir, board);
  return note;
}

function addPinPicture(baseDir, dataUrl, x, y) {
  const image = checkPinImage({ dataUrl });
  const board = getPinboard(baseDir);
  const note = {
    id: crypto.randomUUID(), text: '', color: PIN_PICTURE_COLOR,
    x: Number(x) || 0, y: Number(y) || 0, strokes: [], image, createdAt: nowIso(),
  };
  board.notes.push(note);
  savePinboard(baseDir, board);
  return note;
}

function updatePinNote(baseDir, id, patch) {
  const board = getPinboard(baseDir);
  const note = board.notes.find((x) => x.id === id);
  if (!note) throw new Error('Sticky note not found: ' + id);
  patch = patch || {};
  if (patch.text != null) note.text = String(patch.text);
  if (patch.color != null) note.color = String(patch.color);
  if (patch.x != null && isFinite(Number(patch.x))) note.x = Number(patch.x);
  if (patch.y != null && isFinite(Number(patch.y))) note.y = Number(patch.y);
  if (patch.w != null) {
    const w = cleanPinNoteSize(patch.w, PIN_NOTE_MIN_W, PIN_NOTE_MAX_W);
    if (w != null) note.w = w;
  }
  if (patch.h != null) {
    const h = cleanPinNoteSize(patch.h, PIN_NOTE_MIN_H, PIN_NOTE_MAX_H);
    if (h != null) note.h = h;
  }
  if ('strokes' in patch) {
    if (!Array.isArray(patch.strokes)) throw new Error('Invalid strokes (needs an array)');
    note.strokes = patch.strokes;
  }
  if ('image' in patch) note.image = checkPinImage(patch.image);
  /* Migrate old-shape notes to the round-2 shape on first update. */
  if (!Array.isArray(note.strokes)) note.strokes = [];
  if (!('image' in note)) note.image = null;
  note.color = pinNoteColor(note);
  savePinboard(baseDir, board);
  return note;
}

function deletePinNote(baseDir, id) {
  const board = getPinboard(baseDir);
  if (!board.notes.some((x) => x.id === id)) throw new Error('Sticky note not found: ' + id);
  board.notes = board.notes.filter((x) => x.id !== id);
  savePinboard(baseDir, board);
  return { ok: true };
}

/* ---------------- Exams (desk-calendar countdown) ---------------- */

function examsFile(baseDir) { return path.join(baseDir, 'exams.json'); }

function readExams(baseDir) {
  const data = readJson(examsFile(baseDir), null);
  const list = Array.isArray(data) ? data
    : (data && Array.isArray(data.exams) ? data.exams : []);
  return list.filter((e) => e && e.id && e.name && /^\d{4}-\d{2}-\d{2}$/.test(String(e.date || '')));
}

function writeExams(baseDir, list) { writeJsonAtomic(examsFile(baseDir), { exams: list }); }

function listExams(baseDir) {
  return readExams(baseDir).slice().sort((a, b) =>
    a.date.localeCompare(b.date) || String(a.createdAt || '').localeCompare(String(b.createdAt || '')));
}

function addExam(baseDir, exam) {
  exam = exam || {};
  const name = String(exam.name == null ? '' : exam.name).trim();
  if (!name) throw new Error('Exam needs a name');
  const entry = {
    id: crypto.randomUUID(),
    name: name.slice(0, 60),
    date: checkEventDate(exam.date),
    createdAt: nowIso(),
  };
  const list = readExams(baseDir);
  list.push(entry);
  writeExams(baseDir, list);
  return entry;
}

function deleteExam(baseDir, id) {
  const list = readExams(baseDir);
  if (!list.some((x) => x.id === id)) throw new Error('Exam not found: ' + id);
  writeExams(baseDir, list.filter((x) => x.id !== id));
  return { ok: true };
}

/* Whole days from the local calendar day of `from` until `dateKey`
   (yyyy-mm-dd): 0 = today, 1 = tomorrow, negative = past. UTC-midnight
   arithmetic on the date keys only, so DST never skews the count. */
function daysUntil(dateKey, from) {
  checkDate(dateKey);
  const f = from instanceof Date ? from : new Date(from || Date.now());
  const a = Date.UTC(f.getFullYear(), f.getMonth(), f.getDate());
  const [y, m, d] = String(dateKey).split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - a) / 86400000);
}

/* Nearest exam that is today or in the future (past exams are kept in
   the list but never shown on the desk calendar). */
function nearestExam(baseDir, from) {
  const upcoming = listExams(baseDir)
    .map((e) => ({ ...e, daysLeft: daysUntil(e.date, from) }))
    .filter((e) => e.daysLeft >= 0)
    .sort((a, b) => a.daysLeft - b.daysLeft);
  return upcoming[0] || null;
}

/* ---------------- Study stats + timer (coffee cup) ---------------- */

function studyFile(baseDir) { return path.join(baseDir, 'study.json'); }

const DEFAULT_STUDY_PREFS = {
  pomodoro: false,        // OPTIONAL: off = plain stopwatch/countdown
  plainMode: 'countdown', // 'stopwatch' | 'countdown' (Pomodoro off)
  focusMin: 25, breakMin: 5, countdownMin: 30,
  category: '',           // manually picked study category ('' = none)
  categories: [],         // user-made category names, pickable by hand
  subjects: [],           // [{name, color, weeklyGoalAchieved, weeklyGoalWeekKey}]
};

/* Default subject colours, assigned in order when a subject has none
   (including subjects migrated from the old categories-only prefs). */
const SUBJECT_COLORS = [
  '#F4A7C3', '#A8D8C8', '#B7C9F2', '#F7D6A0',
  '#D3B8E8', '#F2B8A0', '#9FD8D2', '#F6E3A1',
  '#F9C6D8', '#F2C4CE', '#E8B8D8', '#C3B2E8',
  '#C9D6F2', '#A9D3E8', '#B8E0D2', '#CDEAC0',
  '#D8E6B8', '#EAF2A0', '#EFC3A0', '#F7B7C8',
];
/* 1.1 defaults: a subject still carrying one migrates to the pastel
   colour in the same slot; custom-picked colours are untouched. */
const LEGACY_SUBJECT_COLORS = ['#E56B9F', '#7C6BD9', '#3FA7A3', '#E8A13D',
  '#5B8DEF', '#D95F5F', '#6BAE5F', '#B45FD9'];
function cleanSubjectColor(value, idx) {
  const v = String(value == null ? '' : value).trim().toUpperCase();
  if (!/^#[0-9A-F]{6}$/.test(v)) {
    return SUBJECT_COLORS[(idx || 0) % SUBJECT_COLORS.length];
  }
  const legacy = LEGACY_SUBJECT_COLORS.indexOf(v);
  return legacy >= 0 ? SUBJECT_COLORS[legacy] : v;
}
/* Weekly goal (1.2): a manual achieved / not-achieved tick per subject,
   no numeric target. weeklyGoalWeekKey is the local Monday (YYYY-MM-DD)
   of the week the tick belongs to — the same Monday..Sunday week the
   study stats use. A tick from any other week reads as not achieved,
   so goals auto-reset when a new week starts; the stale fields are
   dropped on the next save. The pre-1.2 weeklyGoalHours target is
   ignored and dropped by normalization. */
function studyWeekKey(date) {
  const at = date instanceof Date ? date : new Date(date || Date.now());
  const monday = new Date(at.getFullYear(), at.getMonth(),
    at.getDate() - ((at.getDay() + 6) % 7));
  return monday.getFullYear() + '-' +
    String(monday.getMonth() + 1).padStart(2, '0') + '-' +
    String(monday.getDate()).padStart(2, '0');
}
function cleanWeeklyGoal(achieved, weekKey, now) {
  const current = studyWeekKey(now);
  const key = String(weekKey == null ? '' : weekKey).trim();
  // Only a tick stamped with the current Monday counts; anything else
  // (old week, future, malformed, legacy data) is not achieved.
  if (key !== current) return { weeklyGoalAchieved: false, weeklyGoalWeekKey: '' };
  return { weeklyGoalAchieved: !!achieved, weeklyGoalWeekKey: current };
}
/* Merge the pickable names (categories, the pre-1.1 shape) with the
   richer subject rows: every category becomes a subject (default
   colour, no goal) and every subject name stays pickable. */
function cleanStudySubjects(subjects, categories, now) {
  const out = [];
  const add = (name, color, achieved, weekKey) => {
    const clean = cleanStudyCategory(name);
    if (!clean || out.some((x) => x.name.toLowerCase() === clean.toLowerCase())) return;
    out.push({ name: clean, color: cleanSubjectColor(color, out.length),
      ...cleanWeeklyGoal(achieved, weekKey, now) });
  };
  for (const item of Array.isArray(subjects) ? subjects : []) {
    if (item && typeof item === 'object') {
      add(item.name, item.color, item.weeklyGoalAchieved, item.weeklyGoalWeekKey);
    } else add(item);
    if (out.length >= 50) break;
  }
  for (const name of categories || []) { add(name); if (out.length >= 50) break; }
  return out;
}

/* Study categories are chosen by hand in the Study corner and are
   deliberately NOT tied to any notebook: a session keeps the exact
   category picked for it. Sessions logged before categories existed
   have no category field and stay untouched (counted as
   'Uncategorized' in the breakdown, totals unchanged). */
function cleanStudyCategory(value) {
  return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, 60);
}
function cleanStudyCategories(list) {
  const out = [];
  for (const item of Array.isArray(list) ? list : []) {
    const name = cleanStudyCategory(item);
    if (name && !out.some((x) => x.toLowerCase() === name.toLowerCase())) out.push(name);
    if (out.length >= 50) break;
  }
  return out;
}

function normalizeStudyPrefs(prefs, now) {
  const p = prefs && typeof prefs === 'object' ? prefs : {};
  const mins = (v, fallback, max) => {
    const n = Math.round(Number(v));
    return isFinite(n) && n >= 1 && n <= max ? n : fallback;
  };
  const category = cleanStudyCategory(p.category);
  const subjects = cleanStudySubjects(p.subjects,
    [...cleanStudyCategories(p.categories), category], now);
  const categories = subjects.map((x) => x.name);
  return {
    pomodoro: !!p.pomodoro,
    plainMode: p.plainMode === 'stopwatch' ? 'stopwatch' : 'countdown',
    focusMin: mins(p.focusMin, DEFAULT_STUDY_PREFS.focusMin, 240),
    breakMin: mins(p.breakMin, DEFAULT_STUDY_PREFS.breakMin, 120),
    countdownMin: mins(p.countdownMin, DEFAULT_STUDY_PREFS.countdownMin, 480),
    category, categories, subjects,
  };
}

/* Running/paused timer state, persisted so an update, restart or
   crash never loses an unlogged segment (1.7.3: updating mid-session
   dropped 1h30). segmentStartMs is the wall-clock start of the live
   segment; elapsedSec/unloggedSec are the already-folded part;
   savedAt is the last heartbeat, used on restore to tell a quick
   relaunch (keep counting) from a long absence (credit only up to
   the heartbeat, then pause). */
function cleanTimerState(timer) {
  if (!timer || typeof timer !== 'object') return null;
  const num = (v, max) => {
    const n = Number(v);
    return isFinite(n) && n >= 0 ? Math.min(n, max) : 0;
  };
  const segmentStartMs = Number(timer.segmentStartMs);
  const savedAt = Number(timer.savedAt);
  const state = {
    running: !!timer.running,
    phase: timer.phase === 'break' ? 'break' : 'focus',
    elapsedSec: num(timer.elapsedSec, 24 * 3600),
    unloggedSec: num(timer.unloggedSec, 12 * 3600),
    segmentStartMs: isFinite(segmentStartMs) && segmentStartMs > 0
      ? Math.min(segmentStartMs, Date.now()) : null,
    cycle: Math.min(999, Math.max(0, Math.round(Number(timer.cycle)) || 0)),
    done: !!timer.done,
    category: cleanStudyCategory(timer.category),
    savedAt: isFinite(savedAt) && savedAt > 0 ? savedAt : null,
  };
  if (state.running && !state.segmentStartMs) state.running = false;
  if (!state.running && !state.elapsedSec && !state.unloggedSec) return null;
  return state;
}
function saveTimerState(baseDir, timer) {
  const study = readStudy(baseDir);
  study.timer = cleanTimerState(timer);
  writeStudy(baseDir, study);
  return study.timer;
}
function getTimerState(baseDir) { return readStudy(baseDir).timer; }

function readStudy(baseDir) {
  const data = readJson(studyFile(baseDir), null) || {};
  return {
    sessions: Array.isArray(data.sessions) ? data.sessions : [],
    flashcardSets: Array.isArray(data.flashcardSets) ? data.flashcardSets : [],
    prefs: normalizeStudyPrefs(data.prefs),
    sets: Array.isArray(data.sets) ? data.sets : [],
    attempts: Array.isArray(data.attempts) ? data.attempts : [],
    timer: cleanTimerState(data.timer),
  };
}

function writeStudy(baseDir, study) { writeJsonAtomic(studyFile(baseDir), study); }

function getStudyPrefs(baseDir) { return readStudy(baseDir).prefs; }

function saveStudyPrefs(baseDir, prefs) {
  const study = readStudy(baseDir);
  study.prefs = normalizeStudyPrefs({ ...study.prefs, ...(prefs || {}) });
  writeStudy(baseDir, study);
  return study.prefs;
}

/* Subject management (1.1). Rename rewrites past sessions so their
   stats follow the new name; delete only drops the subject from the
   picker — recorded time stays in the stats under its old name.
   Deleting the selected subject falls back to Uncategorized ('').
   Duplicate names (case-insensitive) are blocked. No archive. */
function checkSubjectName(name, prefs, exceptName) {
  const clean = cleanStudyCategory(name);
  if (!clean) throw new Error('Subject needs a name');
  if (clean.toLowerCase() === 'uncategorized') {
    throw new Error('“Uncategorized” is reserved — pick another name');
  }
  const dup = prefs.subjects.some((x) =>
    x.name.toLowerCase() === clean.toLowerCase() &&
    x.name.toLowerCase() !== String(exceptName || '').toLowerCase());
  if (dup) throw new Error('A subject called “' + clean + '” already exists');
  return clean;
}
function renameStudyCategory(baseDir, oldName, newName) {
  const study = readStudy(baseDir);
  const from = cleanStudyCategory(oldName);
  const to = checkSubjectName(newName, study.prefs, from);
  let renamed = 0;
  for (const sess of study.sessions) {
    if (cleanStudyCategory(sess.category).toLowerCase() === from.toLowerCase() && from) {
      sess.category = to; renamed++;
    }
  }
  const subjects = study.prefs.subjects.map((x) =>
    x.name.toLowerCase() === from.toLowerCase() ? { ...x, name: to } : x);
  if (!subjects.some((x) => x.name.toLowerCase() === to.toLowerCase())) {
    subjects.push({ name: to, color: cleanSubjectColor(null, subjects.length),
      weeklyGoalAchieved: false, weeklyGoalWeekKey: '' });
  }
  study.prefs = normalizeStudyPrefs({
    ...study.prefs, subjects,
    categories: subjects.map((x) => x.name),
    category: study.prefs.category.toLowerCase() === from.toLowerCase()
      ? to : study.prefs.category,
  });
  writeStudy(baseDir, study);
  return { prefs: study.prefs, renamedSessions: renamed };
}
function deleteStudyCategory(baseDir, name) {
  const study = readStudy(baseDir);
  const target = cleanStudyCategory(name).toLowerCase();
  const subjects = study.prefs.subjects.filter(
    (x) => x.name.toLowerCase() !== target);
  study.prefs = normalizeStudyPrefs({
    ...study.prefs, subjects,
    categories: subjects.map((x) => x.name),
    category: study.prefs.category.toLowerCase() === target
      ? '' : study.prefs.category,
  });
  writeStudy(baseDir, study);
  return { prefs: study.prefs };
}
function updateStudySubject(baseDir, name, patch) {
  const study = readStudy(baseDir);
  const target = cleanStudyCategory(name).toLowerCase();
  patch = patch && typeof patch === 'object' ? patch : {};
  let found = false;
  const subjects = study.prefs.subjects.map((x) => {
    if (x.name.toLowerCase() !== target) return x;
    found = true;
    const next = { ...x,
      color: patch.color != null ? cleanSubjectColor(patch.color, 0) : x.color };
    if (patch.weeklyGoalAchieved != null || patch.weeklyGoalWeekKey != null) {
      /* Stamp the tick with the week it was made in (the renderer sends
         its Monday; default to the current one). Normalization below
         drops a tick whose week is not the current week. */
      Object.assign(next, cleanWeeklyGoal(
        patch.weeklyGoalAchieved != null ? patch.weeklyGoalAchieved : x.weeklyGoalAchieved,
        patch.weeklyGoalWeekKey != null ? patch.weeklyGoalWeekKey : studyWeekKey()));
    }
    return next;
  });
  if (!found) throw new Error('Subject not found: ' + cleanStudyCategory(name));
  study.prefs = normalizeStudyPrefs({ ...study.prefs, subjects,
    categories: subjects.map((x) => x.name) });
  writeStudy(baseDir, study);
  return { prefs: study.prefs };
}

const SESSION_MODES = ['pomodoro-focus', 'pomodoro-break', 'stopwatch', 'countdown'];

/* One finished (or paused/reset) timer segment. Breaks are logged for
   the session history but never counted as study time. Segments under
   10 seconds are ignored by the renderer; the cap here just stops a
   corrupt payload from inflating the stats. */
function logStudySession(baseDir, session) {
  session = session || {};
  const seconds = Math.round(Number(session.seconds));
  if (!isFinite(seconds) || seconds <= 0) throw new Error('Study session needs a positive duration');
  if (seconds > 12 * 3600) throw new Error('Study session is too long (max 12 hours)');
  const mode = SESSION_MODES.includes(session.mode) ? session.mode : 'stopwatch';
  const endedAt = session.endedAt && !isNaN(Date.parse(session.endedAt))
    ? new Date(session.endedAt).toISOString() : nowIso();
  const category = mode === 'pomodoro-break' ? '' : cleanStudyCategory(session.category);
  const entry = {
    id: crypto.randomUUID(), mode, seconds, category,
    startedAt: new Date(Date.parse(endedAt) - seconds * 1000).toISOString(),
    endedAt, completed: !!session.completed,
  };
  const study = readStudy(baseDir);
  study.sessions.push(entry);
  if (category) {
    // Remember the pick (and the name) for next time; existing
    // sessions are never reclassified.
    study.prefs = normalizeStudyPrefs({
      ...study.prefs, category,
      categories: [...study.prefs.categories, category],
    });
  }
  if (study.sessions.length > 2000) study.sessions = study.sessions.slice(-2000);
  writeStudy(baseDir, study);
  return entry;
}

/* AI flashcard sets are generated on demand and not stored as decks,
   so the stats count sets made (recorded by main.js after a
   successful generation) plus how many cards they held. */
function recordFlashcardSet(baseDir, info) {
  info = info || {};
  const entry = {
    id: crypto.randomUUID(),
    title: String(info.title == null ? '' : info.title).trim().slice(0, 120),
    cards: Math.max(0, Math.round(Number(info.cards)) || 0),
    createdAt: nowIso(),
  };
  const study = readStudy(baseDir);
  study.flashcardSets.push(entry);
  writeStudy(baseDir, study);
  return entry;
}

function localDateKey(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') +
    '-' + String(d.getDate()).padStart(2, '0');
}

/* Scan the library on disk for notebook/page counts and page-edit
   days. A page's edit day is its stamped updatedAt (savePage) or,
   for pages saved before that stamp existed, the file mtime. */
function scanLibrary(baseDir) {
  const out = { notebooks: 0, pages: 0, pageEditDays: {} };
  const bcRoot = path.join(baseDir, 'bookcases');
  if (!fs.existsSync(bcRoot)) return out;
  for (const bcId of fs.readdirSync(bcRoot)) {
    const nbRoot = path.join(bcRoot, bcId, 'notebooks');
    if (!fs.existsSync(nbRoot)) continue;
    for (const nbId of fs.readdirSync(nbRoot)) {
      const meta = readJson(path.join(nbRoot, nbId, 'meta.json'), null);
      if (!meta || !meta.id) continue;
      out.notebooks++;
      const pagesDir = path.join(nbRoot, nbId, 'pages');
      for (const pid of meta.pageOrder || []) {
        out.pages++;
        const file = path.join(pagesDir, pid + '.json');
        let when = null;
        const page = readJson(file, null);
        if (page && page.updatedAt && !isNaN(Date.parse(page.updatedAt))) {
          when = new Date(page.updatedAt);
        } else {
          try { when = fs.statSync(file).mtime; } catch { /* page file gone */ }
        }
        if (when) {
          const key = localDateKey(when);
          out.pageEditDays[key] = (out.pageEditDays[key] || 0) + 1;
        }
      }
    }
  }
  return out;
}

/* Everything the coffee-cup panel shows, computed in one pass.
   `now` is injectable for tests. Week = Monday..Sunday (local). */
function getStudyStats(baseDir, now) {
  const at = now instanceof Date ? now : new Date(now || Date.now());
  const todayKey = localDateKey(at);
  const monday = new Date(at.getFullYear(), at.getMonth(), at.getDate() - ((at.getDay() + 6) % 7));
  const weekStartKey = localDateKey(monday);
  const study = readStudy(baseDir);
  const lib = scanLibrary(baseDir);

  const focus = study.sessions.filter((s) => s.mode !== 'pomodoro-break');
  /* Legacy notebook-heartbeat time (pre-1.1 activity.json) is lumped
     into 'Uncategorized' so totals survive; the data stays on disk,
     only the attribution changes. New study time is credited only by
     the hand-picked subject on timer sessions. */
  const legacyByDay = Activity.legacyStudySecondsByDay(baseDir);
  const subjectByName = new Map(study.prefs.subjects.map(
    (x) => [x.name.toLowerCase(), x]));
  /* Breakdown by the hand-picked category. Pre-category sessions
     (no category field) land in 'Uncategorized' exactly as logged.
     Every pickable subject appears (even at 0) so its colour, weekly
     hours and goal tick always show; deleted subjects keep their recorded
     row under the old name but leave the picker (categories). */
  const byCategoryMap = new Map();
  const catRow = (name) => {
    const key = name.toLowerCase();
    let row = byCategoryMap.get(key);
    if (!row) {
      const subj = subjectByName.get(key);
      row = { category: name, studySeconds: 0, sessions: 0, weekSeconds: 0,
        color: subj ? subj.color : (name === 'Uncategorized' ? '#B9A8B8' : null),
        weeklyGoalAchieved: subj ? subj.weeklyGoalAchieved : null,
        weeklyGoalWeekKey: subj ? subj.weeklyGoalWeekKey : '' };
      byCategoryMap.set(key, row);
    }
    return row;
  };
  for (const subj of study.prefs.subjects) catRow(subj.name);
  for (const s of focus) {
    const name = cleanStudyCategory(s.category) || 'Uncategorized';
    const row = catRow(name);
    const secs = Number(s.seconds) || 0;
    const key = localDateKey(new Date(s.endedAt));
    row.studySeconds += secs;
    if (key >= weekStartKey && key <= todayKey) row.weekSeconds += secs;
    row.sessions++;
  }
  let legacySecondsTotal = 0;
  for (const [day, secs] of Object.entries(legacyByDay)) {
    legacySecondsTotal += secs;
    const row = catRow('Uncategorized');
    row.studySeconds += secs;
    if (day >= weekStartKey && day <= todayKey) row.weekSeconds += secs;
  }
  const byCategory = [...byCategoryMap.values()]
    .filter((r) => r.studySeconds > 0 || subjectByName.has(r.category.toLowerCase()))
    .sort((a, b) => b.studySeconds - a.studySeconds || a.category.localeCompare(b.category));
  /* Picker list only — session names must not resurrect a deleted
     subject back into the picker. */
  const categories = study.prefs.categories.slice();
  const secondsOn = {};
  let studySecondsToday = 0, studySecondsWeek = 0, studySecondsTotal = 0;
  for (const s of focus) {
    const key = localDateKey(new Date(s.endedAt));
    secondsOn[key] = (secondsOn[key] || 0) + (Number(s.seconds) || 0);
    studySecondsTotal += Number(s.seconds) || 0;
    if (key === todayKey) studySecondsToday += Number(s.seconds) || 0;
    if (key >= weekStartKey && key <= todayKey) studySecondsWeek += Number(s.seconds) || 0;
  }
  for (const [day, secs] of Object.entries(legacyByDay)) {
    secondsOn[day] = (secondsOn[day] || 0) + secs;
    studySecondsTotal += secs;
    if (day === todayKey) studySecondsToday += secs;
    if (day >= weekStartKey && day <= todayKey) studySecondsWeek += secs;
  }

  const pagesEditedOn = (key) => lib.pageEditDays[key] || 0;
  let pagesEditedWeek = 0;
  for (const key of Object.keys(lib.pageEditDays)) {
    if (key >= weekStartKey && key <= todayKey) pagesEditedWeek += lib.pageEditDays[key];
  }

  /* Streak: consecutive days (ending today, or yesterday if today has
     nothing yet) with a timer session or a page edit. */
  const active = (key) => (secondsOn[key] || 0) > 0 || pagesEditedOn(key) > 0;
  let streakDays = 0;
  const cursor = new Date(at.getFullYear(), at.getMonth(), at.getDate());
  if (!active(localDateKey(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (active(localDateKey(cursor))) {
    streakDays++;
    cursor.setDate(cursor.getDate() - 1);
  }

  const last7Days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(at.getFullYear(), at.getMonth(), at.getDate() - i);
    const key = localDateKey(d);
    last7Days.push({
      date: key, weekday: d.getDay(),
      studySeconds: secondsOn[key] || 0, pagesEdited: pagesEditedOn(key),
    });
  }

  return {
    notebooks: lib.notebooks,
    pages: lib.pages,
    pagesEditedToday: pagesEditedOn(todayKey),
    pagesEditedWeek,
    studySecondsToday, studySecondsWeek, studySecondsTotal,
    sessionsToday: focus.filter((s) => localDateKey(new Date(s.endedAt)) === todayKey).length,
    streakDays,
    flashcardSets: study.flashcardSets.length,
    flashcardCards: study.flashcardSets.reduce((n, s) => n + (Number(s.cards) || 0), 0),
    last7Days,
    /* Full session history (breaks included, capped at log time) so the
       renderer can bucket Day/Week/Month/Year + the study calendar and
       show a clicked day's sessions without another round-trip. */
    sessions: study.sessions,
    byCategory,
    categories,
    subjects: study.prefs.subjects,
    legacySecondsTotal,
    recentSessions: study.sessions.slice(-8).reverse(),
    prefs: study.prefs,
  };
}
/* Subject leaderboard (1.1): ranked by study time per hand-picked
   subject only — no notebook rows, no pages-edited points. Legacy
   heartbeat time counts under 'Uncategorized'. */
function subjectLeaderboard(baseDir, period, now) {
  const at = now instanceof Date ? now : new Date(now || Date.now());
  const monthPrefix = localDateKey(at).slice(0, 7);
  const inPeriod = (dayKey) => period === 'all' || dayKey.startsWith(monthPrefix);
  const study = readStudy(baseDir);
  const subjectByName = new Map(study.prefs.subjects.map(
    (x) => [x.name.toLowerCase(), x]));
  const bySubject = new Map();
  const rowFor = (name) => {
    const key = name.toLowerCase();
    let row = bySubject.get(key);
    if (!row) {
      const subj = subjectByName.get(key);
      row = { category: name, title: name, studySeconds: 0, sessions: 0,
        color: subj ? subj.color : (name === 'Uncategorized' ? '#B9A8B8' : null),
        weeklyGoalAchieved: subj ? subj.weeklyGoalAchieved : null,
        weeklyGoalWeekKey: subj ? subj.weeklyGoalWeekKey : '' };
      bySubject.set(key, row);
    }
    return row;
  };
  for (const sess of study.sessions) {
    if (sess.mode === 'pomodoro-break') continue;
    const day = localDateKey(new Date(sess.endedAt));
    if (!inPeriod(day)) continue;
    const row = rowFor(cleanStudyCategory(sess.category) || 'Uncategorized');
    row.studySeconds += Number(sess.seconds) || 0;
    row.sessions++;
  }
  for (const [day, secs] of Object.entries(Activity.legacyStudySecondsByDay(baseDir))) {
    if (inPeriod(day)) rowFor('Uncategorized').studySeconds += secs;
  }
  const rows = [...bySubject.values()]
    .filter((r) => r.studySeconds > 0)
    .map((r) => ({ ...r, studyMinutes: Math.round(r.studySeconds / 60) }))
    .sort((a, b) => b.studySeconds - a.studySeconds ||
      a.category.localeCompare(b.category));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return {
    period: period === 'all' ? 'all' : 'month',
    month: monthPrefix,
    rows,
    totals: { studyMinutes: rows.reduce((sum, r) => sum + r.studyMinutes, 0) },
  };
}

/* ---------------- Semester goals (pinned on the pinboard) ---------------- */

function goalsFile(baseDir) { return path.join(baseDir, 'goals.json'); }

function readGoals(baseDir) {
  const data = readJson(goalsFile(baseDir), null);
  return data && Array.isArray(data.goals) ? data.goals : [];
}
function writeGoals(baseDir, list) { writeJsonAtomic(goalsFile(baseDir), { goals: list }); }

function checkGoalTitle(title) {
  const clean = String(title == null ? '' : title).trim();
  if (!clean) throw new Error('Goal needs a title');
  return clean.slice(0, 120);
}
function checkGoalNumber(value, field, allowZero) {
  const n = Number(value);
  if (!isFinite(n) || n < 0 || (!allowZero && n === 0)) {
    throw new Error('Goal ' + field + ' must be a number ' + (allowZero ? 'of 0 or more' : 'above 0'));
  }
  return n;
}
/* achievedAt is stamped the moment progress first reaches the target
   and cleared again if progress drops back below it. */
function stampGoal(goal) {
  if (goal.progress >= goal.target) { if (!goal.achievedAt) goal.achievedAt = nowIso(); }
  else goal.achievedAt = null;
  return goal;
}

function listGoals(baseDir) { return readGoals(baseDir); }

function addGoal(baseDir, goal) {
  goal = goal || {};
  const g = stampGoal({
    id: crypto.randomUUID(),
    title: checkGoalTitle(goal.title),
    target: checkGoalNumber(goal.target, 'target', false),
    progress: goal.progress == null ? 0 : checkGoalNumber(goal.progress, 'progress', true),
    unit: String(goal.unit == null ? '' : goal.unit).trim().slice(0, 24),
    color: String(goal.color || '#FFC9D6'),
    x: Number(goal.x) || 0, y: Number(goal.y) || 0,
    createdAt: nowIso(), achievedAt: null,
  });
  const list = readGoals(baseDir);
  list.push(g);
  writeGoals(baseDir, list);
  return g;
}

function updateGoal(baseDir, id, patch) {
  const list = readGoals(baseDir);
  const g = list.find((x) => x.id === id);
  if (!g) throw new Error('Goal not found: ' + id);
  patch = patch || {};
  if ('title' in patch) g.title = checkGoalTitle(patch.title);
  if ('target' in patch) g.target = checkGoalNumber(patch.target, 'target', false);
  if ('progress' in patch) g.progress = checkGoalNumber(patch.progress, 'progress', true);
  if ('unit' in patch) g.unit = String(patch.unit == null ? '' : patch.unit).trim().slice(0, 24);
  if ('color' in patch) g.color = String(patch.color || g.color);
  if (patch.x != null && isFinite(Number(patch.x))) g.x = Number(patch.x);
  if (patch.y != null && isFinite(Number(patch.y))) g.y = Number(patch.y);
  stampGoal(g);
  writeGoals(baseDir, list);
  return g;
}

function deleteGoal(baseDir, id) {
  const list = readGoals(baseDir);
  if (!list.some((x) => x.id === id)) throw new Error('Goal not found: ' + id);
  writeGoals(baseDir, list.filter((x) => x.id !== id));
  return { ok: true };
}

/* ---------------- Weekly study timetable ----------------
   Blocks repeat weekly (day: 0 = Monday .. 6 = Sunday). Every block
   syncs with Reminders: creating/moving/editing a block (re)creates a
   reminder for its next occurrence, deleting the block deletes that
   reminder. The reminder id is stored on the block so the pair never
   drifts apart. */

function timetableFile(baseDir) { return path.join(baseDir, 'timetable.json'); }
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

function readTimetable(baseDir) {
  const data = readJson(timetableFile(baseDir), null);
  return data && Array.isArray(data.blocks) ? data.blocks : [];
}
function writeTimetable(baseDir, list) { writeJsonAtomic(timetableFile(baseDir), { blocks: list }); }

function checkBlockDay(day) {
  const d = Number(day);
  if (!Number.isInteger(d) || d < 0 || d > 6) throw new Error('Timetable day must be 0 (Mon) to 6 (Sun)');
  return d;
}
function checkBlockTimes(start, end) {
  const s = checkEventTime(start, 'start');
  const e = checkEventTime(end, 'end');
  if (!s || !e) throw new Error('Timetable block needs a start and end time (HH:MM)');
  if (e <= s) throw new Error('Timetable block must end after it starts');
  return { start: s, end: e };
}
/* Next local occurrence of a weekly block as a reminders-style due
   string (yyyy-mm-ddTHH:MM, local time). If the block is later today
   it is today, otherwise the same weekday next week. */
function nextTimetableDue(day, start, from) {
  const d = checkBlockDay(day);
  const t = checkEventTime(start, 'start');
  if (!t) throw new Error('Timetable block needs a start time (HH:MM)');
  const now = from ? new Date(from) : new Date();
  const [hh, mm] = t.split(':').map(Number);
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh, mm, 0, 0);
  const todayIdx = (now.getDay() + 6) % 7; // JS Sun=0 -> Mon=0..Sun=6
  let add = (d - todayIdx + 7) % 7;
  if (add === 0 && target.getTime() <= now.getTime()) add = 7;
  target.setDate(target.getDate() + add);
  const pad = (n) => String(n).padStart(2, '0');
  return target.getFullYear() + '-' + pad(target.getMonth() + 1) + '-' + pad(target.getDate()) +
    'T' + pad(target.getHours()) + ':' + pad(target.getMinutes());
}
function syncBlockReminder(baseDir, block) {
  if (block.reminderId) {
    try { deleteReminder(baseDir, block.reminderId); } catch (e) { /* already gone */ }
    block.reminderId = null;
  }
  const text = 'Study: ' + block.title + ' (' + DAY_NAMES[block.day] + ' ' +
    block.start + '-' + block.end + ')';
  block.reminderId = addReminder(baseDir, text, nextTimetableDue(block.day, block.start)).id;
  return block;
}

function getTimetable(baseDir) {
  return {
    blocks: readTimetable(baseDir).slice().sort((a, b) =>
      a.day - b.day || String(a.start).localeCompare(String(b.start))),
  };
}

function addTimetableBlock(baseDir, block) {
  block = block || {};
  const times = checkBlockTimes(block.start, block.end);
  const b = {
    id: crypto.randomUUID(),
    title: checkEventTitle(block.title),
    day: checkBlockDay(block.day),
    start: times.start, end: times.end,
    color: String(block.color || '#C5DBF5'),
    reminderId: null, createdAt: nowIso(),
  };
  syncBlockReminder(baseDir, b);
  const list = readTimetable(baseDir);
  list.push(b);
  writeTimetable(baseDir, list);
  return b;
}

function updateTimetableBlock(baseDir, id, patch) {
  const list = readTimetable(baseDir);
  const b = list.find((x) => x.id === id);
  if (!b) throw new Error('Timetable block not found: ' + id);
  patch = patch || {};
  if ('title' in patch) b.title = checkEventTitle(patch.title);
  if ('day' in patch) b.day = checkBlockDay(patch.day);
  if ('start' in patch || 'end' in patch) {
    const times = checkBlockTimes(
      'start' in patch ? patch.start : b.start,
      'end' in patch ? patch.end : b.end);
    b.start = times.start; b.end = times.end;
  }
  if ('color' in patch) b.color = String(patch.color || b.color);
  syncBlockReminder(baseDir, b); // reminder follows the block
  writeTimetable(baseDir, list);
  return b;
}

function deleteTimetableBlock(baseDir, id) {
  const list = readTimetable(baseDir);
  const b = list.find((x) => x.id === id);
  if (!b) throw new Error('Timetable block not found: ' + id);
  if (b.reminderId) {
    try { deleteReminder(baseDir, b.reminderId); } catch (e) { /* already gone */ }
  }
  writeTimetable(baseDir, list.filter((x) => x.id !== id));
  return { ok: true };
}

/* ---------------- Quiz / flashcard sets + mock exam attempts ---------------- */


function cleanCards(cards) {
  return (Array.isArray(cards) ? cards : []).slice(0, 200)
    .filter((c) => c && String(c.front || '').trim())
    .map((c) => ({ front: String(c.front).slice(0, 2000), back: String(c.back || '').slice(0, 4000) }));
}
function cleanQuiz(quiz) {
  return (Array.isArray(quiz) ? quiz : []).slice(0, 200)
    .filter((q) => q && String(q.question || '').trim() &&
      Array.isArray(q.choices) && q.choices.length >= 2 && q.choices.length <= 6 &&
      Number.isInteger(q.answerIndex) && q.answerIndex >= 0 && q.answerIndex < q.choices.length)
    .map((q) => ({
      question: String(q.question).slice(0, 2000),
      choices: q.choices.map((c) => String(c).slice(0, 500)),
      answerIndex: q.answerIndex,
      explanation: String(q.explanation || '').slice(0, 2000),
    }));
}

function listQuizSets(baseDir) { return readStudy(baseDir).sets; }

function saveQuizSet(baseDir, set) {
  set = set || {};
  const title = String(set.title == null ? '' : set.title).trim();
  if (!title) throw new Error('Quiz set needs a title');
  const cards = cleanCards(set.cards);
  const quiz = cleanQuiz(set.quiz);
  if (!cards.length && !quiz.length) {
    throw new Error('Quiz set needs at least one flashcard or quiz question');
  }
  const data = readStudy(baseDir);
  const existing = set.id ? data.sets.find((x) => x.id === set.id) : null;
  const saved = {
    id: existing ? existing.id : crypto.randomUUID(),
    title: title.slice(0, 120),
    source: String(set.source || 'manual').slice(0, 60),
    cards, quiz,
    createdAt: existing ? existing.createdAt : nowIso(),
    updatedAt: nowIso(),
  };
  if (existing) data.sets[data.sets.indexOf(existing)] = saved;
  else data.sets.push(saved);
  writeStudy(baseDir, data);
  return saved;
}

function deleteQuizSet(baseDir, id) {
  const data = readStudy(baseDir);
  if (!data.sets.some((x) => x.id === id)) throw new Error('Quiz set not found: ' + id);
  data.sets = data.sets.filter((x) => x.id !== id);
  writeStudy(baseDir, data);
  return { ok: true };
}

function listExamAttempts(baseDir) {
  return readStudy(baseDir).attempts.slice()
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
}

function saveExamAttempt(baseDir, attempt) {
  attempt = attempt || {};
  const total = Number(attempt.total);
  const correct = Number(attempt.correct);
  if (!Number.isInteger(total) || total <= 0) throw new Error('Exam attempt needs a question total');
  if (!Number.isInteger(correct) || correct < 0 || correct > total) {
    throw new Error('Exam score must be between 0 and the question total');
  }
  const data = readStudy(baseDir);
  const modes = ['multiple', 'truefalse', 'matching', 'written', 'mixed'];
  const saved = {
    id: crypto.randomUUID(),
    title: String(attempt.title || 'Mock test').slice(0, 120),
    source: String(attempt.source || '').slice(0, 60),
    mode: modes.includes(attempt.mode) ? attempt.mode : null,
    direction: attempt.direction === 'meaning-term'
      ? 'meaning-term' : 'term-meaning',
    timeLimitSec: Number(attempt.timeLimitSec) > 0
      ? Math.min(180 * 60, Math.round(Number(attempt.timeLimitSec))) : null,
    correct, total,
    percent: Math.round((correct / total) * 100),
    durationSec: Math.max(0, Math.round(Number(attempt.durationSec) || 0)),
    autoSubmitted: !!attempt.autoSubmitted,
    review: (Array.isArray(attempt.review) ? attempt.review : [])
      .slice(0, 200).map((r) => ({
        question: String((r && r.question) || '').slice(0, 2000),
        correct: !!(r && r.correct),
        answered: !!(r && r.answered),
        mode: modes.includes(r && r.mode) ? r.mode : null,
        expected: String((r && r.expected) || '').slice(0, 2000),
        answer: String((r && r.answer) || '').slice(0, 2000),
      })),
    createdAt: nowIso(),
  };
  data.attempts.push(saved);
  if (data.attempts.length > 100) data.attempts = data.attempts.slice(-100);
  writeStudy(baseDir, data);
  return saved;
}


module.exports = {
  getDayNote, saveDayNote, listMonthNotes,
  listEvents, addEvent, updateEvent, deleteEvent,
  getWhiteboard, saveWhiteboard,
  listReminders, addReminder, toggleReminder, deleteReminder, markReminderNotified,
  getPinboard, savePinboard, addPinNote, addPinPicture, updatePinNote, deletePinNote,
  listExams, addExam, deleteExam, daysUntil, nearestExam,
  getStudyPrefs, saveStudyPrefs, logStudySession, saveTimerState, getTimerState, recordFlashcardSet, getStudyStats,
  renameStudyCategory, deleteStudyCategory, updateStudySubject, subjectLeaderboard,
  cleanStudyCategory, studyWeekKey,
  PIN_NOTE_MIN_W, PIN_NOTE_MAX_W, PIN_NOTE_MIN_H, PIN_NOTE_MAX_H,
  listGoals, addGoal, updateGoal, deleteGoal,
  getTimetable, addTimetableBlock, updateTimetableBlock, deleteTimetableBlock, nextTimetableDue,
  listQuizSets, saveQuizSet, deleteQuizSet, listExamAttempts, saveExamAttempt,
};
