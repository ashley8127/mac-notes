# MacNotes

A CollaNote-style, local-first note-taking app for macOS. Notebooks, handwriting
with pen-tablet pressure support, PDF annotation, autosave — no account, no cloud.

## Features (v1)
- **Home = Library**, 5 zones:
  - **Bookcase (giá sách)**: create / rename / delete bookcases; each holds many notebooks. Hierarchy: Library > Bookcase > Notebook > Page.
  - **Calendar (lịch)**: month view with a short note per day (exams, deadlines) — data layer + API in v1, UI to come.
  - **Whiteboard**: one free-draw board (strokes, text, images), saved separately — data layer + API in v1, UI to come.
  - **Reminds (nhắc việc)**: create / delete / mark done, with due date-time — data layer + API in v1, UI to come.
  - **Pinboard (bảng ghim)**: sticky notes with text, paper color, free x/y position — data layer + API in v1, UI to come.
- Notebooks: create / rename / delete; pages: add / insert at position / delete / reorder (A4 pages)
- Bookcase color palettes (`paletteId` + 5 hex colors, default "space-cadet"); notebook covers (`cover: {style, color}`) and paper (`paper: {template: grid|line|dot|blank, pattern}`)
- Import a PDF as a **Book** (`kind: 'book'`, PDF kept in `assets/book.pdf`, annotate pages created on first open)
- Page bookmarks (color ribbon), page templates (blank / grid / line / dot / cornell / timetable / todo / weekly), stickers & washi tape persisted per page
- Calendar events (title, date, optional start/end time) alongside per-day notes; pinboard sticky notes you can draw on + pinned pictures; whiteboard infinite canvas with saved camera (pan/zoom)
- Library search across bookcase / notebook titles and page text boxes
- Reminder notifications: a native macOS notification fires at each reminder's due time (once only, persisted)
- Page version history: one snapshot per page per day (newest 30 kept), list + restore
- Notebook password lock: locked notebooks refuse to open/save until unlocked for the session. **This is a privacy lock, not encryption** — page files on disk remain plain JSON; anyone with access to the Mac user account can read them. It only stops casual opening inside the app.
- Settings (`settings.json`: backup folder, auto-backup, shortcuts) and whole-library ZIP backup (manual export, or auto-backup daily + on quit)
- Drawing: pen (Pointer Events pressure), pencil (graphite), ink pen
  (fountain pen, pressure + velocity), highlighter, stroke eraser,
  hold-to-snap shapes (line / rect / circle / triangle), lasso select
  (move / delete / duplicate), ruler (straight lines at the ruler angle),
  colors, sizes, undo/redo, zoom & pan, zoom-box hook for a magnified
  writing area. Stickers/washi tape render in the draw engine (washi
  below ink, stickers above ink) so PNG/PDF export includes them.
  Tool names + stroke formats are documented at the top of
  `renderer/draw.js`.
- Text boxes, insert images
- Open a PDF (PDF.js), render pages, annotate on top
- Autosave; export a page to PNG, a notebook to PDF

Out of scope for v1 (explicitly): AI features, lecture audio recording.
UI for calendar / whiteboard / reminds / pinboard is intentionally minimal in
v1 (backend + API first); the user will choose the UI design afterwards.

## Status (2026-12-12)
- **Backend v1: done.** Data layer + IPC for all 5 library zones
  (bookcase / calendar / whiteboard / reminds / pinboard), drawing engine
  with pen pressure, PDF open + annotate, autosave, export PNG/PDF.
- **UI: not designed yet.** The current interface is a minimal temporary
  shell that exists only to exercise the backend. The real UI design is
  the owner's to choose — the frontend will be built once she provides /
  approves the design. Until then, calendar / whiteboard / reminds /
  pinboard have APIs but no screens.
- Packaged build: `MacNotes-0.1.0-arm64-mac.zip` (macOS arm64, unsigned).

## Install
1. Download and unzip `MacNotes-0.1.0-arm64-mac.zip` → `MacNotes.app`.
2. The app is unsigned, so on first launch **right-click the app → Open**
   (don't double-click), then confirm **Open** in the dialog. If macOS
   still blocks it: System Settings → Privacy & Security → **Open Anyway**.
3. Optionally drag `MacNotes.app` into `/Applications`.
4. Pen input is built for a graphics tablet (tested design target:
   XP-Pen Deco 640) — install the tablet driver, then draw with pressure.

## Development workflow & QA
- Work is split by task, one branch each: `feat/frontend`,
  `feat/backend`, `test/qa`. `feat/frontend` is parked until the UI
  design is chosen.
- A separate verifier agent reviews each branch (re-runs tests, reads the
  code) and only then merges into `main`. No branch merges without the
  verifier's approval.
- Automated harness: 42/42 checks passing (syntax, storage API, organizer
  API, draw engine, PDF.js, IPC coverage, packaging). Living report:
  `docs/TEST-REPORT.md`.
- Not yet verified on a real Mac: actual pen pressure on macOS, native
  file dialogs, PDF pixel rendering, and persistence in
  `~/Library/Application Support/MacNotes`. First real-Mac test is the
  owner's smoke test (draw with the pen, open + annotate a PDF, export).

## Roadmap
1. Owner chooses / provides the UI design.
2. Frontend for the 5 library zones (calendar, whiteboard, reminds,
   pinboard screens on top of the existing APIs).
3. Polish: known small issues from the verifier's list (id validation,
   undo/redo init guard, sort order, IPC error surfacing, date checks).

## Storage (local-first)
Everything lives under the app's userData directory
(`~/Library/Application Support/MacNotes/` on macOS). No cloud, no account,
nothing leaves the machine.

```
bookcases/<bookcase-id>/meta.json
                                ({id, title, paletteId, palette: [5 hex colors], ...})
bookcases/<bookcase-id>/notebooks/<notebook-id>/meta.json
                                ({id, title, pageOrder, cover: {style, color},
                                  paper: {template, pattern}, kind: 'notebook'|'book',
                                  pdfFile: 'assets/book.pdf' (books), lock: {salt, hash}|null})
bookcases/<bookcase-id>/notebooks/<notebook-id>/pages/<page-id>.json
                                ({strokes, texts, images, stickers, bookmark, template, ...})
bookcases/<bookcase-id>/notebooks/<notebook-id>/pages/.history/<page-id>/<yyyy-mm-dd>.json
                                (daily page version snapshots, newest 30)
bookcases/<bookcase-id>/notebooks/<notebook-id>/assets/   (imported PDFs incl. book.pdf, images)
calendar/<yyyy-mm-dd>.json      (one short note per day: {date, text})
calendar/events.json            ([{id, title, date, start, end, createdAt}])
whiteboard.json                 ({strokes, texts, images, camera: {x, y, zoom}})
reminders.json                  ({reminders: [{id, text, due, done, createdAt, notifiedAt}]})
pinboard.json                   ({notes: [{id, text, color, x, y, strokes, image, createdAt}]})
settings.json                   ({backupFolder, autoBackup, shortcuts})
```

A page JSON holds its strokes (pen/highlighter, with pressure per point),
text boxes, images, stickers/washi, bookmark color and template; unknown
fields are preserved on save. Everything is plain files, so a notebook can be
inspected or backed up with Finder. Old data files without the newer fields
load with defaults (default palette/cover/paper, no bookmark, blank template,
whiteboard camera at origin). The notebook password lock stores only a
salted scrypt hash in `meta.json` and gates the storage API while locked —
again, a privacy lock, not encryption. Library backup zips this whole
directory (system `zip`); auto-backup writes
`macnotes-backup-<yyyy-mm-dd>.zip` to the configured backup folder once a
day and on quit.

## How it works
Three layers, no build step (vanilla JS + HTML/CSS):

- **Main process (`main.js`)** — Electron app lifecycle, creates the
  `BrowserWindow` (1280×860, `preload.js`, `contextIsolation` on,
  `nodeIntegration` off), a minimal native menu (Edit / View / Window), and
  all `ipcMain.handle` channels. It never touches the filesystem directly for
  notes: storage channels delegate to `main/storage.js` (bookcases /
  notebooks / pages / assets) and organizer channels to `main/organizer.js`
  (calendar / whiteboard / reminders / pinboard), both with
  `baseDir = <userData>` (the MacNotes folder itself).
- **Preload (`preload.js`)** — exposes one object, `window.macNotes`, via
  `contextBridge`: `macNotes.storage.*` (bookcases/palettes,
  notebooks/covers/paper/books, pages/insert/bookmarks/templates/versions,
  lock/unlock, search, settings, library export),
  `macNotes.organizer.*` (day notes, calendar events, whiteboard, reminders,
  pinboard notes/pictures),
  `macNotes.dialog.*` (open PDF / open image), `macNotes.export.*`
  (save page PNG, export notebook PDF). The renderer has no Node access.
- **Renderer (`renderer/`)** — `index.html` (layout + element IDs the app
  code binds to), `styles.css` (light pastel theme), and plain scripts loaded
  in order: `draw.js` (pen/highlighter/eraser/text/image, undo/redo, zoom),
  `pdf.js` (PDF.js rendering + annotation), `storage.js` (renderer-side
  wrapper around `window.macNotes`), `app.js` (wires sidebar, pages,
  toolbar and autosave together). PDF.js is loaded as an ES module from
  `node_modules/pdfjs-dist/build/pdf.min.mjs` and attached to
  `window.pdfjsLib` before `pdf.js` runs.

Storage layout (see Storage above): Library > Bookcase > Notebook > Page;
one folder per bookcase/notebook, `meta.json` (title, page order), one JSON
file per page under `pages/`, imported PDFs and images under `assets/`.
Calendar notes, whiteboard, reminders and pinboard are separate top-level
JSON files, so each zone can be backed up or reset independently.

## Keyboard shortcuts
- `Cmd/Ctrl + Z` — Undo
- `Cmd/Ctrl + Shift + Z` — Redo
- `Delete` / `Backspace` — Delete lasso selection
- `Cmd/Ctrl + D` — Duplicate lasso selection
- `Esc` — Clear lasso selection / hide ruler

(Tool shortcuts P / H / E / T / I are bound in the renderer; see the toolbar
tooltips.)

## First launch (unsigned app)
The .app is unsigned — on first launch, right-click it and choose Open.

## Run / build
```sh
npm install
npm start            # dev run
npm run build        # macOS arm64 .zip with unsigned .app in dist/
```
