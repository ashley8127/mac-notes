/* MacNotes study activity (main process, Node).
   Powers the personal subject leaderboard: how long each notebook was
   open for studying + how many distinct pages were edited.
   Stored as daily aggregates in <baseDir>/activity.json:
     { days: { 'yyyy-mm-dd': { '<bcId>/<nbId>':
         { bcId, nbId, studySeconds, pages: [pageId, ...] } } } }
   Daily buckets make "this month" vs "all time" a simple filter and
   keep the file tiny (one row per notebook per day). Pages are stored
   as a set per day, so autosaving the same page 50 times counts once;
   editing it again tomorrow counts again. */
const fs = require('fs');
const path = require('path');

function activityFile(baseDir) { return path.join(baseDir, 'activity.json'); }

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

function dayKey(d) {
  d = d instanceof Date ? d : new Date(d || Date.now());
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return d.getFullYear() + '-' + mm + '-' + dd;
}

function load(baseDir) {
  const data = readJson(activityFile(baseDir), null);
  if (!data || typeof data !== 'object' || !data.days || typeof data.days !== 'object') {
    return { days: {} };
  }
  return data;
}

function bucketFor(data, date, bcId, nbId) {
  const day = dayKey(date);
  if (!data.days[day] || typeof data.days[day] !== 'object') data.days[day] = {};
  const key = bcId + '/' + nbId;
  if (!data.days[day][key] || typeof data.days[day][key] !== 'object') {
    data.days[day][key] = { bcId, nbId, studySeconds: 0, pages: [] };
  }
  const bucket = data.days[day][key];
  if (!Array.isArray(bucket.pages)) bucket.pages = [];
  if (!(bucket.studySeconds >= 0)) bucket.studySeconds = 0;
  return bucket;
}

function requireIds(bcId, nbId) {
  if (typeof bcId !== 'string' || !bcId || typeof nbId !== 'string' || !nbId) {
    throw new Error('Invalid notebook reference for activity tracking');
  }
}

/* Renderer heartbeat while a notebook is open. Seconds are clamped so a
   stuck/asleep renderer can never credit more than 5 minutes at once. */
function recordStudy(baseDir, bcId, nbId, seconds, now) {
  requireIds(bcId, nbId);
  const secs = Math.max(0, Math.min(300, Math.round(Number(seconds) || 0)));
  if (!secs) return { ok: true, credited: 0 };
  const data = load(baseDir);
  bucketFor(data, now, bcId, nbId).studySeconds += secs;
  writeJsonAtomic(activityFile(baseDir), data);
  return { ok: true, credited: secs };
}

/* Called from storage.savePage: one distinct page per day counts once. */
function recordPageEdit(baseDir, bcId, nbId, pageId, now) {
  requireIds(bcId, nbId);
  if (typeof pageId !== 'string' || !pageId) return { ok: true, counted: false };
  const data = load(baseDir);
  const bucket = bucketFor(data, now, bcId, nbId);
  const counted = !bucket.pages.includes(pageId);
  if (counted) bucket.pages.push(pageId);
  writeJsonAtomic(activityFile(baseDir), data);
  return { ok: true, counted };
}

/* Legacy heartbeat time (pre-1.1, credited per open notebook) is no
   longer shown per notebook: callers lump it into 'Uncategorized' so
   totals survive. Returns { 'yyyy-mm-dd': studySeconds }. Data on disk
   is kept untouched. */
function legacyStudySecondsByDay(baseDir) {
  const data = load(baseDir);
  const byDay = {};
  for (const [day, entries] of Object.entries(data.days)) {
    if (!entries || typeof entries !== 'object') continue;
    let sec = 0;
    for (const bucket of Object.values(entries)) {
      if (bucket) sec += Math.max(0, Number(bucket.studySeconds) || 0);
    }
    if (sec > 0) byDay[day] = sec;
  }
  return byDay;
}

/* Rank notebooks. `catalog` maps '<bcId>/<nbId>' -> {title, bookcaseTitle,
   coverColor} for notebooks that still exist; activity for deleted
   notebooks is dropped from the board. Score blends both signals:
   1 point per study minute + 5 points per page edited. */
function leaderboard(baseDir, period, catalog, now) {
  const when = now instanceof Date ? now : new Date(now || Date.now());
  const monthPrefix = dayKey(when).slice(0, 7); // yyyy-mm
  const data = load(baseDir);
  const byNotebook = new Map();
  for (const [day, entries] of Object.entries(data.days)) {
    if (period !== 'all' && !day.startsWith(monthPrefix)) continue;
    if (!entries || typeof entries !== 'object') continue;
    for (const bucket of Object.values(entries)) {
      if (!bucket || !bucket.bcId || !bucket.nbId) continue;
      const key = bucket.bcId + '/' + bucket.nbId;
      if (catalog && !catalog[key]) continue; // deleted notebook
      let row = byNotebook.get(key);
      if (!row) {
        row = {
          bcId: bucket.bcId, nbId: bucket.nbId,
          title: (catalog && catalog[key] && catalog[key].title) || 'Notebook',
          bookcaseTitle: (catalog && catalog[key] && catalog[key].bookcaseTitle) || '',
          coverColor: (catalog && catalog[key] && catalog[key].coverColor) || null,
          studySeconds: 0, pagesEdited: 0, activeDays: 0,
        };
        byNotebook.set(key, row);
      }
      row.studySeconds += Math.max(0, Number(bucket.studySeconds) || 0);
      row.pagesEdited += Array.isArray(bucket.pages) ? bucket.pages.length : 0;
      row.activeDays += 1;
    }
  }
  const rows = [...byNotebook.values()]
    .filter((r) => r.studySeconds > 0 || r.pagesEdited > 0)
    .map((r) => ({
      ...r,
      studyMinutes: Math.round(r.studySeconds / 60),
      score: Math.round(r.studySeconds / 60) + r.pagesEdited * 5,
    }))
    .sort((a, b) => b.score - a.score || b.studySeconds - a.studySeconds ||
      b.pagesEdited - a.pagesEdited || a.title.localeCompare(b.title));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return {
    period: period === 'all' ? 'all' : 'month',
    month: monthPrefix,
    rows,
    totals: {
      studyMinutes: rows.reduce((s, r) => s + r.studyMinutes, 0),
      pagesEdited: rows.reduce((s, r) => s + r.pagesEdited, 0),
    },
  };
}

module.exports = { recordStudy, recordPageEdit, leaderboard, dayKey, legacyStudySecondsByDay };
