# MacNotes — Test Report

**Date/time:** Saturday 2026-12-12, 08:20 Asia/Ho_Chi_Minh (updated run)
**Repo:** https://github.com/ashley8127/mac-notes (public)
**Branch tested:** `feat/backend` @ `2667066` — "fix(backend): include main/ in build.files; renderPage always renders (no dims-cache skip)"
**Harness:** `tools/macnotes-harness.js` (Node, no extra dependencies) — v2.1, updated for the new Library data model + build.files coverage check
**Harness command:**

```sh
node tools/macnotes-harness.js ~/workspace/mac-notes   # feat/backend checkout, HEAD 2667066
```

**Result: 42/42 checks passed, 0 FAILED, 0 skipped** (against `feat/backend` 2667066).
Harness exits 0 on all-pass.

## Verify HOLD + fixes (08:15, independent verifier)

The independent verifier ran harness v2 (41/41 PASS) plus its own storage
(24/24) and organizer (20/20 + 11/11 edge) round-trips and a build trial —
and put `feat/backend` @ `eb4f181` on **HOLD, DO NOT MERGE** for 2 real bugs:

1. **Bug 1 — packaged app could not launch.** `build.files` omitted the
   whole `main/` directory, so `app.asar` had no `main/storage.js` /
   `main/organizer.js` and `main.js:7` (`require('./main/storage.js')`)
   crashed on launch. **Fix:** `"main/**/*"` added to `build.files`
   (commit `2667066`). Harness check #41 only verified *listed* entries
   exist, so it could not catch a missing entry — new check #42 below
   (build.files must cover `main.js`, `preload.js`, `main/`, `renderer/`)
   closes that gap.
2. **Bug 2 — PDF-page export lost the PDF background.** `renderPage`
   returned cached dims on a cache hit without rendering into the passed
   canvas, so export compositing into a fresh tmp canvas produced a blank
   background. **Fix:** cache early-return removed; every `renderPage`
   call renders (commit `2667066`). Verified with a stub test
   (`/tmp/pdf-fix-test.js`): two renders into two canvases → 2
   `page.render` calls, dims 595×842 both times. The old cache helpers
   (`cacheKey`/`getCache`/`renderCache`) are now unused — left in place,
   cleanup later.

Both fixes are on `feat/backend` @ `2667066`, re-run below (42/42), and
sent back to the verifier for delta re-verification + merge.

## What changed in harness v2 (vs the 07:56 run)

The data model changed after the first run (Library > Bookcase > Notebook > Page;
organizer zones added), so the harness was updated to match — the old harness
tested the pre-refactor storage API and would fail against the new code for
harness reasons, not app bugs:

- **(b) storage checks** rewritten to the bookcase API: every call now takes
  `bookcaseId` first; `baseDir` is the userData root
  (`bookcases/<bc>/notebooks/<nb>/…`); added create/rename/delete bookcase
  checks; asset path now verified under
  `bookcases/<bc>/notebooks/<nb>/assets/…`; **readAsset is now verified
  directly** (the old report's known failure is fixed — see below).
- **(b2) organizer checks added (7 checks):** calendar day-note save/get +
  month list + bad-date rejection; whiteboard save/get; reminders
  add/list/toggle/delete; pinboard add/update/move/delete + whole-board save/get.
- **(e) IPC checks** extended: `orgBridge()` calls in `renderer/storage.js`
  and `Organizer.*` calls in `renderer/app.js` now map to `organizer.*`;
  33 renderer calls / 33 preload exposures / 33 main handlers verified.

Three harness assertions were corrected during this run after reading
`main/organizer.js` (harness-contract mismatches, not app bugs):
`getDayNote` returns `{date, text: ''}` for an empty day by design (not null);
`saveWhiteboard`/`savePinboard` stamp `updatedAt`, so content fields are
compared and `updatedAt` is asserted present separately.

**Harness v2.1** adds check #42 (build.files coverage — see "Verify HOLD +
fixes" above), after the verifier proved check #41 cannot catch a missing
`build.files` entry.

## Results (feat/backend @ 2667066)

| # | Check | Result | Notes |
|---|-------|--------|-------|
| 1 | syntax: main/organizer.js | PASS | `node --check` clean |
| 2 | syntax: main/storage.js | PASS | `node --check` clean |
| 3 | syntax: renderer/app.js | PASS | `node --check` clean |
| 4 | syntax: renderer/draw.js | PASS | `node --check` clean |
| 5 | syntax: renderer/pdf.js | PASS | `node --check` clean |
| 6 | syntax: renderer/storage.js | PASS | `node --check` clean |
| 7 | syntax: main.js | PASS | root file, extra to spec |
| 8 | syntax: preload.js | PASS | root file, extra to spec |
| 9 | storage: listBookcases starts empty | PASS | temp dir via `fs.mkdtemp` |
| 10 | storage: createBookcase | PASS | listed after create |
| 11 | storage: listNotebooks starts empty in new bookcase | PASS | |
| 12 | storage: createNotebook | PASS | seeds 1 page |
| 13 | storage: addPage | PASS | |
| 14 | storage: savePage stroke+text round-trip | PASS | pen stroke (3 pts, pressure) + text box survive `getNotebook` |
| 15 | storage: movePage reorder | PASS | page moved to index 0 |
| 16 | storage: saveAsset + readAsset round-trip | PASS | `'hello'` base64 → `assets/hello.txt`, bytes verified via fs AND `readAsset` |
| 17 | storage: deletePage refuses the last page | PASS | throws `Không xóa được trang cuối cùng` |
| 18 | storage: renameNotebook | PASS | |
| 19 | storage: renameBookcase | PASS | |
| 20 | storage: deleteNotebook + list empty again | PASS | |
| 21 | storage: deleteBookcase + list empty again | PASS | |
| 22 | organizer: calendar saveDayNote + getDayNote round-trip | PASS | empty day returns `{date, text: ''}` |
| 23 | organizer: calendar listMonthNotes | PASS | 2 notes in 2026-12, 0 in 2027-01 |
| 24 | organizer: calendar rejects bad date | PASS | `13-12-2026` throws |
| 25 | organizer: whiteboard save/get round-trip | PASS | strokes/texts/images; `updatedAt` stamped |
| 26 | organizer: reminders add/list/toggle/delete | PASS | |
| 27 | organizer: pinboard add/update/move/delete | PASS | move = updatePinNote x/y |
| 28 | organizer: pinboard save/get whole board | PASS | notes round-trip; `updatedAt` stamped |
| 29 | draw: loads in vm + instantiates with stub canvas | PASS | stub 2d context (no-op methods), no real DOM |
| 30 | draw: loadStrokes/getStrokes round-trip | PASS | |
| 31 | draw: undo/redo | PASS | `loadStrokes` seeds history *at* the loaded state, so `undo()` right after load is a no-op (`canUndo() === false`). Undo/redo are exercised via `clear()` → `undo()` restores the stroke → `redo()` empties again |
| 32 | draw: setTool/setColor/setSize do not throw | PASS | eraser → pen, `#ff0000`, size 5 |
| 33 | pdfjs: loads in Node | PASS | `pdfjs-dist/legacy/build/pdf.mjs` via dynamic import (from `~/workspace/mac-notes/node_modules`) |
| 34 | pdfjs: minimal PDF has numPages === 1 | PASS | hand-built 1-page PDF, `disableWorker: true` |
| 35 | pdfjs: getPage(1) succeeds | PASS | A4 595×842 pt |
| 36 | ipc: every renderer call has preload exposure + main handler | PASS | 33 calls verified (15 storage + 14 organizer + 2 dialog + 2 export) |
| 37 | ipc: every preload exposure has a main handler | PASS | 33 exposures verified |
| 38 | ipc: no handler channel is unused by preload | PASS | 33 channels all reachable |
| 39 | package: main is main.js | PASS | |
| 40 | package: build target mac/arm64/zip | PASS | |
| 41 | package: build.files covers all app code dirs | PASS | **NEW in harness v2.1** — regression guard for verify Bug 1: `main.js`, `preload.js`, `main/`, `renderer/` must all be covered by a `build.files` entry (7 entries) |
| 42 | package: build.files all exist | PASS | 7 entries verified (incl. `node_modules/pdfjs-dist/build/*.min.mjs` under the main checkout's `node_modules`) |

### Full harness output (against `feat/backend` 2667066)

```text
MacNotes QA harness — repo: /home/hatch/workspace/mac-notes
PASS  syntax: main/organizer.js — node --check clean
PASS  syntax: main/storage.js — node --check clean
PASS  syntax: renderer/app.js — node --check clean
PASS  syntax: renderer/draw.js — node --check clean
PASS  syntax: renderer/pdf.js — node --check clean
PASS  syntax: renderer/storage.js — node --check clean
PASS  syntax: main.js — node --check clean
PASS  syntax: preload.js — node --check clean
PASS  storage: listBookcases starts empty
PASS  storage: createBookcase
PASS  storage: listNotebooks starts empty in new bookcase
PASS  storage: createNotebook
PASS  storage: addPage
PASS  storage: savePage stroke+text round-trip
PASS  storage: movePage reorder
PASS  storage: saveAsset + readAsset round-trip — assets/hello.txt via fs + readAsset
PASS  storage: deletePage refuses the last page
PASS  storage: renameNotebook
PASS  storage: renameBookcase
PASS  storage: deleteNotebook + list empty again
PASS  storage: deleteBookcase + list empty again
PASS  organizer: calendar saveDayNote + getDayNote round-trip
PASS  organizer: calendar listMonthNotes
PASS  organizer: calendar rejects bad date
PASS  organizer: whiteboard save/get round-trip
PASS  organizer: reminders add/list/toggle/delete
PASS  organizer: pinboard add/update/move/delete
PASS  organizer: pinboard save/get whole board
PASS  draw: loads in vm + instantiates with stub canvas — stub 2d context, no DOM
PASS  draw: loadStrokes/getStrokes round-trip
PASS  draw: undo/redo
PASS  draw: setTool/setColor/setSize do not throw
PASS  pdfjs: loads in Node — loaded node_modules/pdfjs-dist/legacy/build/pdf.mjs
PASS  pdfjs: minimal PDF has numPages === 1
PASS  pdfjs: getPage(1) succeeds — A4 595x842 pt
PASS  ipc: every renderer call has preload exposure + main handler — 33 calls verified
PASS  ipc: every preload exposure has a main handler — 33 exposures verified
PASS  ipc: no handler channel is unused by preload — 33 channels all reachable
PASS  package: main is main.js
PASS  package: build target mac/arm64/zip
PASS  package: build.files covers all app code dirs — 7 entries cover main.js, preload.js, main/, renderer/
PASS  package: build.files all exist — 7 entries verified

42/42 checks passed
```

## Previous run (superseded)

07:56 run against `main` @ `d2615d3`: **28/29 passed, 1 FAILED** — the FAIL was
`storage.readAsset` missing end-to-end (no preload exposure, no
`ipcMain.handle('storage:read-asset')`, no `readAsset` export). That bug was
**fixed on `feat/backend`** (commit `dc254d4`, "fix(backend): read-asset IPC
for PDF/image assets; notebookPdf default filename") and is now verified by
check #16 and check #36 above. The old harness (pre-refactor storage API) is
superseded by harness v2 in this commit.

## NOT verified

This harness runs on Linux (this VM) with stubbed DOM/canvas and Node only. It cannot prove any of the following — all untested on her MacBook (SSH unreachable at time of writing):

- **Real pen-tablet pressure on macOS** — pressure values (`e.pressure`) are stubbed; the draw engine's pressure tapering was only exercised with synthetic points in a `vm`.
- **Real Electron window launch on macOS** — `electron .` / the packaged `.app` was never launched; `main.js` window creation, menu, dialogs, and `printToPDF` export are untested end-to-end.
- **Real PDF rendering pixels** — pdfjs-dist loads and parses a minimal PDF in Node, but no page was ever rasterised to a canvas and no rendered pixels were compared; `renderer/pdf.js` rendering paths are untested.
- **Real file dialogs / save flows** (`dialog:open-pdf`, `dialog:open-image`, `export:save-png`, `export:notebook-pdf`) — IPC channels exist and are wired, but the native dialogs were never opened.
- **Packaged build** — `electron-builder --mac --arm64` was not run by QA; only `package.json` build config and `build.files` existence were checked.
- **Persistence across app restarts / real `userData` path** — storage was tested in a temp dir, not under the macOS `~/Library/Application Support` location.
- **Calendar / whiteboard / reminders / pinboard UI** — the organizer data layer and IPC are tested, but there is no UI for these zones yet (frontend paused by user decision; only the bookcase UI exists in the temporary renderer).

## Round 2 (2026-12-12) — library-room UI + full feature set

Branches, each verified by an independent verifier agent before merge:
- `feat/backend` @ 02de547 → merged 256b438. Verifier spot tests 18/18
  (palette/cover/paper, PDF book byte round-trip, events, pin picture,
  whiteboard camera, search, insert/bookmark/template/stickers, backup zip,
  version snapshot/restore/prune, password lock + hash never leaked to
  renderer, settings, old-format backward compat, IPC parity 55 channels).
  Author suite 37/37. Harness 42/42 pre- and post-merge.
- `feat/tools` @ 6f80dcb → merged 6e74ca4. draw.js only; API backward
  compatible (0 methods removed, 39 added); pencil/inkpen/shapes/lasso/
  ruler/zoom-box/sticker rendering; author stub tests 75/75; harness 42/42.
- `feat/frontend` @ e312d51 → merged 2a9d08e. Isometric library-room home,
  12 palettes (Space Cadet exact), paper templates + patterns, 5 zones,
  page flip/overview/insert, stickers/washi, zoom box, backup/shortcut
  settings, lock/version UI, drag & drop. Verifier static checks: all
  window.macNotes/Store/Organizer calls exist in preload, all 82 element
  ids exist, node --check clean x6. Harness 44/44 on final main.

Deferred / known gaps (honest):
- Two-page spread view: not built.
- Washi pattern in PNG/PDF export renders as solid translucent color
  (pattern on screen only); emoji stickers export correctly.
- Calendar event edit (updateEvent) not wired in UI — add/delete only.
- QA harness extension for round-2 APIs (Codex, test/qa branch) did not
  land — run produced no commits and was stopped at the 10:00 deadline;
  round-2 backend coverage comes from verifier spot tests instead.
  Extending tools/macnotes-harness.js remains open.
- Not verified on a real Mac: Electron launch, XP-Pen pressure feel,
  native notifications/dialogs, room-scene visuals. Owner smoke test next.
