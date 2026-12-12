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

## Run / build
```sh
npm install
npm start            # dev run
npm run build        # macOS arm64 .zip with unsigned .app in dist/
```
The .app is unsigned — on first launch, right-click it and choose Open.
