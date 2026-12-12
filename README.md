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
- Notebooks: create / rename / delete; pages: add / delete / reorder (A4 pages)
- Drawing: pen (Pointer Events pressure), highlighter, stroke eraser, colors, sizes, undo/redo, zoom & pan
- Text boxes, insert images
- Open a PDF (PDF.js), render pages, annotate on top
- Autosave; export a page to PNG, a notebook to PDF

Out of scope for v1 (explicitly): AI features, lecture audio recording.
UI for calendar / whiteboard / reminds / pinboard is intentionally minimal in
v1 (backend + API first); the user will choose the UI design afterwards.

## Storage (local-first)
Everything lives under the app's userData directory
(`~/Library/Application Support/MacNotes/` on macOS). No cloud, no account,
nothing leaves the machine.

```
bookcases/<bookcase-id>/meta.json
bookcases/<bookcase-id>/notebooks/<notebook-id>/meta.json
bookcases/<bookcase-id>/notebooks/<notebook-id>/pages/<page-id>.json
bookcases/<bookcase-id>/notebooks/<notebook-id>/assets/   (imported PDFs, images)
calendar/<yyyy-mm-dd>.json      (one short note per day: {date, text})
whiteboard.json                 ({strokes, texts, images})
reminders.json                  ({reminders: [{id, text, due, done, createdAt}]})
pinboard.json                   ({notes: [{id, text, color, x, y, createdAt}]})
```

A page JSON holds its strokes (pen/highlighter, with pressure per point),
text boxes and images. Everything is plain files, so a notebook can be
inspected or backed up with Finder.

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
  `contextBridge`: `macNotes.storage.*` (bookcases, notebooks/pages/assets),
  `macNotes.organizer.*` (day notes, whiteboard, reminders, pinboard),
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
