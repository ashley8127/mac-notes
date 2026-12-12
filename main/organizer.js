/* MacNotes organizer layer (main process, Node).
   Home zones beyond bookcases, all local-first under baseDir
   (app.getPath('userData') = ~/Library/Application Support/mac-notes):
     calendar/<yyyy-mm-dd>.json  {date, text, updatedAt}
     calendar/events.json        [{id, title, date, start, end, createdAt}]
     whiteboard.json             {strokes, texts, images, camera:{x,y,zoom}, updatedAt}
     reminders.json              {reminders: [{id, text, due, done, createdAt, notifiedAt}]}
     pinboard.json               {notes: [{id, text, color, x, y, strokes, image, createdAt}], updatedAt}
   All functions are synchronous and throw Errors with clear messages. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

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

function getWhiteboard(baseDir) {
  const data = readJson(whiteboardFile(baseDir), null);
  if (!data) return { strokes: [], texts: [], images: [], camera: { x: 0, y: 0, zoom: 1 }, updatedAt: null };
  return {
    ...data, // no field stripping: keep anything the frontend stored
    strokes: Array.isArray(data.strokes) ? data.strokes : [],
    texts: Array.isArray(data.texts) ? data.texts : [],
    images: Array.isArray(data.images) ? data.images : [],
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

function getPinboard(baseDir) {
  const data = readJson(pinboardFile(baseDir), null);
  if (!data) return { notes: [], updatedAt: null };
  return {
    notes: (Array.isArray(data.notes) ? data.notes : []).map((n) =>
      (n && typeof n === 'object' ? { ...n, color: pinNoteColor(n) } : n)),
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

module.exports = {
  getDayNote, saveDayNote, listMonthNotes,
  listEvents, addEvent, updateEvent, deleteEvent,
  getWhiteboard, saveWhiteboard,
  listReminders, addReminder, toggleReminder, deleteReminder, markReminderNotified,
  getPinboard, savePinboard, addPinNote, addPinPicture, updatePinNote, deletePinNote,
};
