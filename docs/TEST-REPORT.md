# MacNotes — Test Report

**Date/time:** Saturday 2026-12-12, 07:56 Asia/Ho_Chi_Minh
**Repo:** https://github.com/ashley8127/mac-notes (public)
**Branch tested:** `main` @ `d2615d3` — "Merge feat/drawing" (`d2615d3df6dbd64180b8365483789940575446e9`)
**Harness:** `tools/macnotes-harness.js` (Node, no extra dependencies)
**Harness command:**

```sh
node tools/macnotes-harness.js ~/workspace/mac-notes-qa   # worktree, branch test/qa, based on main d2615d3
node tools/macnotes-harness.js ~/workspace/mac-notes       # main checkout (see note below)
```

**Result: 28/29 checks passed, 1 FAILED, 0 skipped** (against `main` d2615d3).
Harness exits non-zero on any FAIL (exit code 1 on the `main` run).

## Results

| # | Check | Result | Notes |
|---|-------|--------|-------|
| 1 | syntax: main/storage.js | PASS | `node --check` clean |
| 2 | syntax: renderer/app.js | PASS | `node --check` clean |
| 3 | syntax: renderer/draw.js | PASS | `node --check` clean |
| 4 | syntax: renderer/pdf.js | PASS | `node --check` clean |
| 5 | syntax: renderer/storage.js | PASS | `node --check` clean |
| 6 | syntax: main.js | PASS | root file, extra to spec |
| 7 | syntax: preload.js | PASS | root file, extra to spec |
| 8 | storage: listNotebooks starts empty | PASS | temp dir via `fs.mkdtemp` |
| 9 | storage: createNotebook | PASS | seeds 1 page |
| 10 | storage: addPage | PASS | |
| 11 | storage: savePage stroke+text round-trip | PASS | pen stroke (3 pts, pressure) + text box survive `getNotebook` |
| 12 | storage: movePage reorder | PASS | page moved to index 0 |
| 13 | storage: saveAsset + read back | PASS | `'hello'` base64 → `assets/hello.txt`, bytes verified by reading the file off disk. **Note:** `main/storage.js` exports `saveAsset` but **no `readAsset`** — the bytes were verified with `fs`, not through a storage API |
| 14 | storage: deletePage refuses the last page | PASS | throws `Không xóa được trang cuối cùng` |
| 15 | storage: renameNotebook | PASS | |
| 16 | storage: deleteNotebook + list empty again | PASS | |
| 17 | draw: loads in vm + instantiates with stub canvas | PASS | stub 2d context (no-op methods), no real DOM |
| 18 | draw: loadStrokes/getStrokes round-trip | PASS | |
| 19 | draw: undo/redo | PASS | See note: `loadStrokes` seeds history *at* the loaded state, so `undo()` right after load is a no-op (`canUndo() === false`). Undo/redo are exercised via `clear()` → `undo()` restores the stroke → `redo()` empties again |
| 20 | draw: setTool/setColor/setSize do not throw | PASS | eraser → pen, `#ff0000`, size 5 |
| 21 | pdfjs: loads in Node | PASS | `pdfjs-dist/legacy/build/pdf.mjs` via dynamic import (from `~/workspace/mac-notes/node_modules`) |
| 22 | pdfjs: minimal PDF has numPages === 1 | PASS | hand-built 1-page PDF, `disableWorker: true` |
| 23 | pdfjs: getPage(1) succeeds | PASS | A4 595×842 pt |
| 24 | ipc: every renderer call has preload exposure + main handler | **FAIL** | **`storage.readAsset` is called in `renderer/app.js` (lines 116, 135, 281) but is NOT exposed in `preload.js` and has NO `ipcMain.handle('storage:read-asset', …)` in `main.js` — and `main/storage.js` exports no `readAsset` either. PDF pages and images loaded from assets will throw at runtime (bridge method undefined). See "Known failure" below.** |
| 25 | ipc: every preload exposure has a main handler | PASS | 14 exposures verified |
| 26 | ipc: no handler channel is unused by preload | PASS | 14 channels all reachable |
| 27 | package: main is main.js | PASS | |
| 28 | package: build target mac/arm64/zip | PASS | |
| 29 | package: build.files all exist | PASS | 6 entries verified (incl. `node_modules/pdfjs-dist/build/*.min.mjs` under the main checkout's `node_modules`) |

### Full harness output (against `main` d2615d3)

```text
MacNotes QA harness — repo: /home/hatch/workspace/mac-notes-qa
PASS  syntax: main/storage.js — node --check clean
PASS  syntax: renderer/app.js — node --check clean
PASS  syntax: renderer/draw.js — node --check clean
PASS  syntax: renderer/pdf.js — node --check clean
PASS  syntax: renderer/storage.js — node --check clean
PASS  syntax: main.js — node --check clean
PASS  syntax: preload.js — node --check clean
PASS  storage: listNotebooks starts empty
PASS  storage: createNotebook
PASS  storage: addPage
PASS  storage: savePage stroke+text round-trip
PASS  storage: movePage reorder
PASS  storage: saveAsset + read back — read via fs at assets/hello.txt (no readAsset export in storage.js)
PASS  storage: deletePage refuses the last page
PASS  storage: renameNotebook
PASS  storage: deleteNotebook + list empty again
PASS  draw: loads in vm + instantiates with stub canvas — stub 2d context, no DOM
PASS  draw: loadStrokes/getStrokes round-trip
PASS  draw: undo/redo
PASS  draw: setTool/setColor/setSize do not throw
PASS  pdfjs: loads in Node — loaded node_modules/pdfjs-dist/legacy/build/pdf.mjs
PASS  pdfjs: minimal PDF has numPages === 1
PASS  pdfjs: getPage(1) succeeds — A4 595x842 pt
FAIL  ipc: every renderer call has preload exposure + main handler — mismatches: storage.readAsset (not exposed in preload.js)
PASS  ipc: every preload exposure has a main handler — 14 exposures verified
PASS  ipc: no handler channel is unused by preload — 14 channels all reachable
PASS  package: main is main.js
PASS  package: build target mac/arm64/zip
PASS  package: build.files all exist — 6 entries verified

28/29 checks passed — 1 FAILED
```

## Known failure (real app bug, NOT fixed by QA)

**`storage.readAsset` is missing end-to-end on `main`.**

- Called: `renderer/app.js:116` (PDF page assets), `:135` and `:281` (image assets) — `window.macNotes.storage.readAsset(notebookId, file)`.
- Missing: no `readAsset` in `preload.js` (`window.macNotes.storage`), no `ipcMain.handle('storage:read-asset', …)` in `main.js`, no `readAsset` export in `main/storage.js` (only `saveAsset` exists).
- Impact: opening a notebook page that has a PDF or image asset will fail at runtime (`window.macNotes.storage.readAsset is not a function`). Saving assets works; reading them back through the bridge does not.
- Status: **already fixed on another branch, not yet on `main`.** Commit `dc254d4` ("fix(backend): read-asset IPC for PDF/image assets; notebookPdf default filename") on `feat/frontend` adds it. Verified: running the same harness against the main checkout (`~/workspace/mac-notes`, HEAD `15382ba`, on `feat/frontend`) gives **29/29 checks passed**, exit 0. Merging `feat/frontend` (or cherry-picking `dc254d4`) into `main` should clear this FAIL. QA did not modify any app code.

## NOT verified

This harness runs on Linux (this VM) with stubbed DOM/canvas and Node only. It cannot prove any of the following — all untested on her MacBook (SSH unreachable at time of writing):

- **Real pen-tablet pressure on macOS** — pressure values (`e.pressure`) are stubbed; the draw engine's pressure tapering (`_strokeWidth`) was only exercised with synthetic points in a `vm`.
- **Real Electron window launch on macOS** — `electron .` / the packaged `.app` was never launched; `main.js` window creation, menu, dialogs, and `printToPDF` export are untested end-to-end.
- **Real PDF rendering pixels** — pdfjs-dist loads and parses a minimal PDF in Node, but no page was ever rasterised to a canvas and no rendered pixels were compared; `renderer/pdf.js` rendering paths are untested.
- **Real file dialogs / save flows** (`dialog:open-pdf`, `dialog:open-image`, `export:save-png`, `export:notebook-pdf`) — IPC channels exist and are wired, but the native dialogs were never opened.
- **Packaged build** — `electron-builder --mac --arm64` was not run; only `package.json` build config and `build.files` existence were checked.
- **Persistence across app restarts / real `userData` path** — storage was tested in a temp dir, not under the macOS `~/Library/Application Support` location.
