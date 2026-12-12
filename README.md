# MacNotes

A CollaNote-style, local-first note-taking app for macOS. Notebooks, handwriting
with pen-tablet pressure support, PDF annotation, autosave — no account, no cloud.

## Features (v1)
- Notebooks: create / rename / delete; pages: add / delete / reorder (A4 pages)
- Drawing: pen (Pointer Events pressure), highlighter, stroke eraser, colors, sizes, undo/redo, zoom & pan
- Text boxes, insert images
- Open a PDF (PDF.js), render pages, annotate on top
- Autosave; export a page to PNG, a notebook to PDF

Out of scope for v1 (explicitly): AI features, lecture audio recording.

## Storage (local-first)
Each notebook is a folder under the app's userData directory
(`~/Library/Application Support/MacNotes/notebooks/<notebook-id>/` on macOS):
`meta.json` + `pages/<page-id>.json` (strokes, text, images) + `assets/` (PDFs, images).
No cloud, no account, nothing leaves the machine.

## How it works
Three layers, no build step (vanilla JS + HTML/CSS):

- **Main process (`main.js`)** — Electron app lifecycle, creates the
  `BrowserWindow` (1280×860, `preload.js`, `contextIsolation` on,
  `nodeIntegration` off), a minimal native menu (Edit / View / Window), and
  all `ipcMain.handle` channels. It never touches the filesystem directly for
  notes: every storage channel delegates to `main/storage.js` with
  `baseDir = <userData>/notebooks`.
- **Preload (`preload.js`)** — exposes one object, `window.macNotes`, via
  `contextBridge`: `macNotes.storage.*` (notebooks/pages/assets),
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

Storage layout (see Storage above): one folder per notebook, `meta.json`
(title, page order), one JSON file per page under `pages/`, imported PDFs
and images under `assets/`. Everything is plain files, so a notebook can be
inspected or backed up with Finder.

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
