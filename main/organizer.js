/* MacNotes organizer layer (main process, Node).
   Home zones beyond bookcases, all local-first under baseDir
   (app.getPath('userData') = ~/Library/Application Support/MacNotes):
     calendar/<yyyy-mm-dd>.json  {date, text, updatedAt}
     whiteboard.json             {strokes, texts, images, updatedAt}
     reminders.json              {reminders: [{id, text, due, done, createdAt}]}
     pinboard.json               {notes: [{id, text, color, x, y, createdAt}], updatedAt}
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
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) throw new Error('Ngày không hợp lệ (cần yyyy-mm-dd): ' + date);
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
  if (!/^\d{4}-\d{2}$/.test(String(yyyyMm || ''))) throw new Error('Tháng không hợp lệ (cần yyyy-mm): ' + yyyyMm);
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

/* ---------------- Whiteboard ---------------- */

function whiteboardFile(baseDir) { return path.join(baseDir, 'whiteboard.json'); }

function getWhiteboard(baseDir) {
  const data = readJson(whiteboardFile(baseDir), null);
  if (!data) return { strokes: [], texts: [], images: [], updatedAt: null };
  return {
    strokes: Array.isArray(data.strokes) ? data.strokes : [],
    texts: Array.isArray(data.texts) ? data.texts : [],
    images: Array.isArray(data.images) ? data.images : [],
    updatedAt: data.updatedAt || null,
  };
}

function saveWhiteboard(baseDir, data) {
  if (!data || typeof data !== 'object') throw new Error('Whiteboard data không hợp lệ');
  const clean = {
    strokes: Array.isArray(data.strokes) ? data.strokes : [],
    texts: Array.isArray(data.texts) ? data.texts : [],
    images: Array.isArray(data.images) ? data.images : [],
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
  if (!clean) throw new Error('Nhắc việc cần có nội dung');
  const list = readReminders(baseDir);
  const r = { id: crypto.randomUUID(), text: clean, due: due || null, done: false, createdAt: nowIso() };
  list.push(r);
  writeReminders(baseDir, list);
  return r;
}

function toggleReminder(baseDir, id, done) {
  const list = readReminders(baseDir);
  const r = list.find((x) => x.id === id);
  if (!r) throw new Error('Nhắc việc không tồn tại: ' + id);
  r.done = !!done;
  writeReminders(baseDir, list);
  return r;
}

function deleteReminder(baseDir, id) {
  const list = readReminders(baseDir);
  if (!list.some((x) => x.id === id)) throw new Error('Nhắc việc không tồn tại: ' + id);
  writeReminders(baseDir, list.filter((x) => x.id !== id));
  return { ok: true };
}

/* ---------------- Pinboard (sticky notes) ---------------- */

function pinboardFile(baseDir) { return path.join(baseDir, 'pinboard.json'); }

function getPinboard(baseDir) {
  const data = readJson(pinboardFile(baseDir), null);
  if (!data) return { notes: [], updatedAt: null };
  return {
    notes: Array.isArray(data.notes) ? data.notes : [],
    updatedAt: data.updatedAt || null,
  };
}

function savePinboard(baseDir, data) {
  if (!data || typeof data !== 'object') throw new Error('Pinboard data không hợp lệ');
  const notes = (Array.isArray(data.notes) ? data.notes : []).map((n) => ({
    id: n.id || crypto.randomUUID(),
    text: String(n.text == null ? '' : n.text),
    color: String(n.color || '#ffd43b'),
    x: Number(n.x) || 0,
    y: Number(n.y) || 0,
    createdAt: n.createdAt || nowIso(),
  }));
  const clean = { notes, updatedAt: nowIso() };
  writeJsonAtomic(pinboardFile(baseDir), clean);
  return clean;
}

function addPinNote(baseDir, text, color, x, y) {
  const clean = String(text == null ? '' : text).trim();
  if (!clean) throw new Error('Sticky note cần có nội dung');
  const board = getPinboard(baseDir);
  const note = { id: crypto.randomUUID(), text: clean, color: String(color || '#ffd43b'), x: Number(x) || 0, y: Number(y) || 0, createdAt: nowIso() };
  board.notes.push(note);
  savePinboard(baseDir, board);
  return note;
}

function updatePinNote(baseDir, id, patch) {
  const board = getPinboard(baseDir);
  const note = board.notes.find((x) => x.id === id);
  if (!note) throw new Error('Sticky note không tồn tại: ' + id);
  patch = patch || {};
  if (patch.text != null) note.text = String(patch.text);
  if (patch.color != null) note.color = String(patch.color);
  if (patch.x != null && isFinite(Number(patch.x))) note.x = Number(patch.x);
  if (patch.y != null && isFinite(Number(patch.y))) note.y = Number(patch.y);
  savePinboard(baseDir, board);
  return note;
}

function deletePinNote(baseDir, id) {
  const board = getPinboard(baseDir);
  if (!board.notes.some((x) => x.id === id)) throw new Error('Sticky note không tồn tại: ' + id);
  board.notes = board.notes.filter((x) => x.id !== id);
  savePinboard(baseDir, board);
  return { ok: true };
}

module.exports = {
  getDayNote, saveDayNote, listMonthNotes,
  getWhiteboard, saveWhiteboard,
  listReminders, addReminder, toggleReminder, deleteReminder,
  getPinboard, savePinboard, addPinNote, updatePinNote, deletePinNote,
};
