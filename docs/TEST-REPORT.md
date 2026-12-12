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

## Round 3 QA (2026-12-12) — A4 pages + English-UI harness check

Branch `test/qa`, off `main` @ `b0c4378` (release 0.2.0). Round 3 in
parallel: interactive library-room home, all UI text to English, notebook
pages auto-A4 (794x1123). This section is the QA side only; it does not
merge anything.

### How to run

```sh
cd ~/workspace/mac-notes-qa3   # or any checkout of test/qa
node tools/macnotes-harness.js
for f in main.js preload.js main/*.js renderer/*.js tools/*.js; do node --check "$f"; done
```

### Baseline

Harness on unmodified `main` @ `b0c4378`: **44/44 checks passed**, exit 0.
After the round-3 additions below: **52/53 passed, 1 FAILED** — the single
failure is the new English-UI check, which is *expected to fail* until the
round-3 i18n work lands (see below). All 44 pre-existing checks still pass,
and `node --check` is clean on all 11 JS files (main.js, preload.js,
main/*.js, renderer/*.js, tools/macnotes-harness.js).

### A4 audit

A4 = 210x297mm = 794x1123 CSS px at 96dpi (ratio 0.70703 vs A4 0.70707)
= 595x842pt. Audited every place a page size is set or used:

| Area | Finding |
|---|---|
| `renderer/app.js` `PAGE_W/PAGE_H` | 794/1123 ✓ — engine resize, paper/PDF rendering, page scaler, thumbnails, overlay clamps, export all derive from these constants |
| `renderer/draw.js` defaults | `DEFAULT_PAGE_W/H` 794/1123 ✓; fresh engine starts A4 before any `resize()` |
| `main/storage.js` `newPage` | 794x1123 ✓ for seed page, `addPage`, `insertPage`, and `kind:'pdf'` pages — **but** `normalizePage` did not force dims, so a legacy/corrupt page or a `savePage` payload with other width/height would persist. **Fixed** (below) |
| `renderer/index.html` + `styles.css` | `paper-canvas` 794x1123; `#page-wrap` and stacked paper/pdf/draw canvases 794x1123px ✓ |
| Page-size choice UI | None ✓ — no A3/A5/Letter/Legal/page-size picker in index.html or app.js (pen-size sliders only; paper *template/pattern* choice is not a size choice). `createNotebook` opts accept cover/paper only, no dims |
| `renderer/paper.js` | Size-agnostic `draw(ctx, w, h, paper)`; all 5 call sites in app.js pass `PAGE_W, PAGE_H` ✓ |
| `renderer/pdf.js` | Source PDFs scaled to fill A4 width (`PAGE_W / size.width`) and stretched to the full A4 page box on screen/export — a non-A4 source PDF is distorted to A4 by design (auto-A4) |
| PNG export | `compositePageCanvas` is exactly 794x1123; `exportCurrentPagePng` exports it ✓ |
| PDF export | `printToPDF({pageSize:'A4'})` ✓ (=595x842pt), page images styled 794x1123px ✓ — **but** no `margins` option, so Chromium's default margins would clip/shrink the full-bleed A4 image and spill onto extra pages. **Fixed** (below). Also `page-break-after:always` on the *last* page image would add a trailing blank page. **Fixed** (below) |
| Whiteboard | Infinite canvas, not a notebook page — out of A4 scope |

Small fixes made on `test/qa` (QA branch, for the verifier to merge):

1. `main/storage.js` — `PAGE_W/PAGE_H` constants; `normalizePage` forces
   `width:794, height:1123` on every read/save/restore, so non-A4 dims can
   never persist. Harness proves it by saving US-Letter dims (612x792) and
   reading back 794x1123.
2. `main.js` — `printToPDF` now passes `margins: {marginType:'none'}` so
   each 794x1123px page image fills the A4 page edge to edge.
3. `renderer/app.js` — PDF-export images get `page-break-after:always`
   only when not the last page (no trailing blank page).

### New harness checks (44 → 53)

Section (g) A4, 8 checks, all PASS:

1. `a4: app.js PAGE_W/PAGE_H are 794x1123` (+ ratio vs 210/297)
2. `a4: draw.js defaults + engine instance are 794x1123` (static + vm
   instantiation; canvas backing store 794x1123 at zoom 1, DPR 1)
3. `a4: storage seeds/adds/inserts only 794x1123 pages (dims forced)`
   (real temp-dir API: seed, addPage, insertPage, pdf page, Letter-dims
   save forced back to A4)
4. `a4: index.html paper canvas + styles.css page box are 794x1123`
5. `a4: no page-size choice UI (index.html + app.js)` (A3/A5/Letter/
   Legal/page-size wording; `PDF.getPageSize()` API excluded)
6. `a4: Paper.draw always called at PAGE_W x PAGE_H` (5 call sites)
7. `a4: PNG export composites at 794x1123 (A4 ratio)`
8. `a4: PDF export is A4 (printToPDF A4, no margins, 794x1123 images)`

Section (h) English UI, 1 check, **FAIL as expected pre-i18n**:

9. `english-ui: no Vietnamese diacritics in index.html + app.js strings` —
   extracts HTML text nodes + attribute values and JS string literals
   (comments and regex literals skipped; template-literal interpolations
   excluded), flags U+00C0–U+024F / U+1E00–U+1EFF (×/÷ excluded), and
   **lists every offender as `file:line: "text"`** before failing.
   Current count on `main` @ `b0c4378`: **295 offenders**
   (104 in `renderer/index.html`, 191 in `renderer/app.js`). This check
   turns green only when the round-3 translation pass has replaced all of
   them; until then the harness exits 1 with this as the only failure.
   Scope note: per the round-3 spec only those two files are scanned.
   Vietnamese strings also remain outside that scope and are *not*
   counted here — `renderer/paper.js` (27, template/pattern names +
   printed template headings), `renderer/palettes.js` (11),
   `renderer/pdf.js` (8, error messages), `renderer/storage.js` (1),
   `main/storage.js` (36, errors/default titles), `main/organizer.js`
   (25), `main.js` (2) — the i18n pass should cover those too if "ALL UI
   text to English" includes error toasts and default titles.

### Not verified (round 3)

Same Linux/headless limits as above: no real Electron window, so the
printToPDF margin fix and PNG/PDF export pixels are verified statically
(options + dimensions in code), not by rendering an actual exported file
on macOS. The interactive library-room home (parallel work) is not
covered by this harness yet.

## Round 4 QA (2026-12-12) — pixel home + UI glitches + pinboard restyle, release 0.4.0

Branches merged to `main` in verified order: `feat/pixel-home` @ `4b3e5aa`
(pixel-art library room; semibold 600 sans room labels/tags/nameplates, no
bundled/handwriting font, dialog typography unchanged; full-English
defaults/demo/UI, no user data renamed; Calendar tag at 386,218 by the desk
calendar), then `fix/ui-glitches` @ `63b55ab` (unclipped dialog
footers/buttons incl. Create bookcase / Apply / Save drawing, balanced
paper/cover pickers with crisp previews, sticky-note draw dialog tool/ink
rows), then `feat/pinboard-restyle` @ `d2d5969` (white polaroid picture
paper incl. legacy yellow picture notes, text stickies keep colours;
stepped wood-frame pegboard-cork board).

Independent verifier first integrated the three branches in a temp clone
(3 mechanical conflicts in `renderer/app.js`/`README.md` resolved: pixel
`PixelHome.setData({remindCount})` wiring kept, old SVG tooltip/clock code
stays deleted, fixed sticky-dialog structure kept with
`pinPaperColor(note)` so picture-note drawing opens white), inspected the
diffs and screenshots (`docs/shots/pixel-home-{light,dark}.png`,
`pinboard-{light,dark}.png`, `sticky-note-draw-dialog{,-narrow}.png`),
cross-checked renderer `$('id')` references against `index.html` (none
missing), and ran `node --check` on all JS. The merged `main` tree was
verified byte-identical to that temp integration tree (excluding
`.git`/`node_modules`/`dist`). A Codex review slice was attempted but
Codex could not run shell tools in this environment (missing
codex-code-mode-host), so that slice is unverified by Codex.

Harness on merged `main`: **56/56 checks passed**, exit 0
(`node tools/macnotes-harness.js`), including the expanded English-UI check
(all app/demo JS string literals + `index.html` + README diacritic-free)
and the 2 pinboard white-paper checks.

### Not verified (round 4)

No real-Mac testing by the verifier: the packaged 0.4.0 app was built and
its zip/`app.asar` contents inspected on Linux, but launch, pen pressure,
native dialogs, and persistence on macOS remain the owner's smoke test.
Two-page spread view remains deferred; washi export and calendar-event
editing limitations from earlier rounds are unchanged.

### Regression checklist (owner-reported glitches, real headless-Electron screenshots)

Rendered from the combined `main` tree (stub bridge, demo data) at
1280x860; evidence in `docs/shots/regression-*.png` plus
`pixel-home-{light,dark}.png`.

| # | Item | Result | Evidence |
|---|------|--------|----------|
| 1 | December text broken/overlapping | PASS | `regression-calendar-december.png` — "December 2026" + "Saturday, 12 December 2026" clean |
| 2 | Create bookcase button clipped + strange dialog scrollbar | PASS (scrollbar fixed in `5363ea7`: palette-picker scrollbar hidden) | `regression-create-bookcase-dialog.png` |
| 3 | + Bookcase sign corner covered | PASS | `regression-home-light.png` / `pixel-home-light.png` |
| 4 | Empty-shelf text misaligned over + | PASS | `regression-home-light.png` — centred pill / + / hint |
| 5 | Reminders clock overlapping shelf / illogical layout | PASS | `regression-home-light.png` — clock board clear between shelf and window |
| 6 | Paper dialog Apply clipped + unbalanced layout | PASS | `regression-paper-dialog-apply.png` — 4x2 grid, Apply fully visible |
| 7 | Sticky draw dialog Save drawing clipped + colour row wrap | PASS | `regression-sticky-draw-dialog.png` (+ narrow shot) — one ink row, Save fully visible |
| 8 | Calendar tag far from calendar | PASS | `regression-home-light.png` — tag at 386,218 under desk calendar |
| 9 | Labels too bold — semibold 600, readable | PASS | `pixel-home-{light,dark}.png`, `LABEL_WEIGHT=600` |
| 10 | Vietnamese left in app/defaults/demo/UI | PASS | harness english-ui check (11 JS files + index.html + README) |
| 11 | No notebook/book title on spines; tooltip still shows title | PASS (`a8012d9`) | `regression-home-light.png` — plain spines + tooltip `Open "DSA" - 24 pages` |


## 0.4.1 polish QA (2026-12-12)

Owner feedback on the 0.4.0 final screenshots, fixed on
`fix/plus-button`: "+" add-notebook glyph reduced 11x11 -> 7x7 and
dead-centred in its dashed slot (spine slot and empty shelf, light +
dark, empty + non-empty shelves); desk-calendar day number centred in
the white page area and letter-spacing centring compensation applied
to spaced room text (tags, calendar month); top bar controls uniform
(search / status / + Bookcase / Settings / Day-Evening measured
132x38 px each, same top edge, headless Electron at 1280x860);
palette dots under shelves reduced (r2 -> r1); floor plant redrawn
as a pot of tulips; shelf decor vase redrawn as a glass vase with
lilies; heart motif removed from spines (tiny diamond); brand line
"your cozy workspace".

Highlighter (same 0.4.1): per-colour offscreen layer composited once
at alpha 0.22 multiply (was 0.35 per segment, darkening at overlaps).
Pixel proof in headless Electron, export-style composite: single
stroke = overlapped strokes = double-pass stroke = RGB(255,243,212)
exactly; text underneath readable. Applies to page canvas, pinboard,
whiteboard, thumbnails, zoom box, and PNG/PDF export (export draws
the composited canvas). Shot: `docs/shots/highlighter.png`.

Evidence: `docs/shots/pixel-home-light.png`,
`docs/shots/pixel-home-dark.png` (1920x1200, headless Electron),
`docs/shots/topbar-light.png`, `docs/shots/topbar-dark.png` (top
strip crops). Harness on the branch: **56/56 checks passed**.
Codex was attempted for the implementation slice but produced no
output in this environment, so the fix was implemented and verified
by agents; real-Mac smoke test remains the owner's.

## 0.4.2 polish QA (2026-12-12)

Owner feedback on the 0.4.1 dark screenshot (hand-circled): stray
dots scattered over bookcase tops, shelf edges, the empty shelf and
near spines, plus the pink heart above "An empty shelf". Root cause
of the dots: the ambient dust-mote particle layer (26 drifting
cream pixels over the whole room). Fix on `fix/stray-dots`
(b88c76a): `drawDust` and its palette entries deleted outright —
lamp flicker, cat, steam, plant sway and window stars stay; every
heart in room decoration removed (empty shelf, + Bookcase sign x2,
desk mug, sofa pillow) with tiny diamonds in their place and the
`heart()` helper deleted. Notebook paper/cover heart motifs are
user-chosen templates, untouched.

Independent verifier: APPROVE (diff limited to pixel-home.js + the
two screenshots; node --check clean; harness 56/56; light+dark
shots read as images — no stray dots, no hearts, scene intact).
Also folded into 0.4.2 (owner follow-up, `fix/nameplate` 128c470,
verifier APPROVE): bookcase nameplates smaller (h 14->11, padX
13->9, font 9->8 semibold) with corner radius 3 instead of a full
pill; other tags unchanged; titles readable/centred in both shots.

Merged to main, packaged `MacNotes-0.4.2-arm64-mac.zip`, GitHub
Release v0.4.2. Real-Mac smoke test remains the owner's.

## 0.4.3 polish QA (2026-12-12)

Owner follow-up right after 0.4.2 shipped: remove the spine-foot
badges (lock icon for locked notebooks, "P" for PDF books) — clean
spines. Fix on `fix/spine-badges` (8c5df68): badge drawing block
deleted from `drawSpine`; hover tooltip still reports locked/PDF
state. Demo seed still includes a locked notebook + PDF book on
the Study bottom shelf, so the re-rendered light/dark screenshots
prove the badges are gone. Independent verifier: APPROVE (diff
limited to pixel-home.js + screenshots, node --check clean,
harness 56/56, shots read as images). Merged to main, packaged
`MacNotes-0.4.3-arm64-mac.zip`, GitHub Release v0.4.3.

## 0.4.4 polish QA (2026-12-12)

Owner feedback batch: remove zone tags, remove top-bar + Bookcase
(keep Ready), one lily vase, spines only for real notebooks, no
washi on pinned pictures, area eraser (stroke splitting), sofa
left, hanging sign lowered. Branches fix/room-polish-044 (2f977b0,
harness 60/60) + fix/pinboard-eraser-044 (bc574f8, harness 62/62).
Independent verifier: APPROVE (temp-clone merge zero conflicts,
combined harness 66/66, node --check clean, screenshots inspected).
Merged to main, packaged MacNotes-0.4.4-arm64-mac.zip, GitHub
Release v0.4.4. Real-Mac smoke test remains the owner's.

## 0.4.5 palettes QA (2026-12-12)

Owner sent nine palette reference images. Duplicate check against the
existing 24 palettes (mean nearest-colour RGB distance per palette):
nearest matches ranged 35.2 (Berry Coast vs Vintage Paper) to 70.9
(Hot Fuchsia Sky vs Lavender) — none same/near-identical, so all nine
added, 33 total: Sakura Night, Sakura Cafe, Buttercup Sky, Peony
Garden, Pantone Collage, Burgundy Blossom, Berry Coast, Coral Sunset,
Hot Fuchsia Sky. Notes: Sakura Cafe's printed last hex F2CF2A is a
saturated yellow that contradicts its "Misty Rose" swatch, so pale
rose #F2CFCF is used; Peony Garden keeps all six reference colours
(picker and shelf dots handle six; modal copy no longer says
"5-colour"). "Cafe" is unaccented to keep the english-ui harness
check green. Harness 66/66, node --check clean, palette-picker
screenshot inspected (`docs/shots/palette-picker.png`, all nine new
palettes visible). Independent verifier review before merge;
packaged `MacNotes-0.4.5-arm64-mac.zip`, GitHub Release v0.4.5.
Real-Mac smoke test remains the owner's.

## AI features QA (2026-12-12, feat/ai)

Gemini AI panel behind the notebook "AI" button: handwriting
recognition (vision, copy / insert as text box, saved as page.aiText),
page/notebook summary, Q&A chat about the notebook, flashcards +
quiz (flip viewer, answer reveal, score). Key design per owner:
she never enters a key — Mie provisions
`~/Library/Application Support/MacNotes/ai-config.json`
({"geminiApiKey": "..."}, chmod 600) over SSH after install; Settings
shows status (set up / not set up) with an optional change field;
no key file = friendly "ask Mie to set it up" message. Model
gemini-3.5-flash with 404 fallback chain (gemini-2.5-flash,
gemini-2.0-flash); key sent as x-goog-api-key header (never in URL,
never logged/returned, redacted from errors); library backup zips
exclude ai-config.json; content sent to Google only on AI button
presses. Harness extended with 12 mocked-Gemini checks (injected
fetchImpl — no real API calls, no real key): status/no-key message,
0600 config write + clear, recognize request shape, 404 fallback,
summary/chat prompts, flashcards JSON validation, 429/network
friendly errors + key redaction, backup-zip exclusion, renderer
text collection (text boxes + aiText deduped), panel/settings
wiring + no key material in repo. Harness 80/80. Screenshots
docs/shots/ai-panel.png + ai-flashcards.png via
tools/render-ai-demo.js (headless Electron, mocked bridge),
inspected as images. Not yet verified: a real Gemini call with a
provisioned key on the owner's Mac (needs Mie to provision + smoke
test after merge/release).

## Scratch paper + sidebar + spread QA (2026-12-12, feat/scratch-spread)

- **📝 Scratch paper** toolbar item (next to Sticker/Paper/Zoom box/History)
  opens a rough-work sheet right of the page: pen/pencil/ink/highlighter/
  area-eraser with current colour+size, Clear + close. Strokes live only in
  renderer state — never saved into the notebook, gone on reload.
- **☰ Pages** header button (or ⌘\) hides/shows the pages sidebar; the
  choice persists for the session (sessionStorage).
- **📖 Spread** shows two facing A4 pages like an open book, pairs
  (1,2),(3,4),…; an odd last page sits alone next to an "End of notebook"
  sheet. Both sheets are fully editable (second DrawEngine + overlay);
  clicking/drawing on a sheet makes it the active page for
  paper/sticker/history/export/AI. Prev/next + arrow keys flip a whole
  spread with a fold-to-spine animation; thumbnail/overview jumps land on
  the right spread. PDF export temporarily drops to single-page and
  restores spread afterwards.
- Harness: 4 new checks (spread pairing/navigation math in
  `renderer/spread.js`, UI wiring, scratch never touches the Store) —
  **106/106 checks passed**. The A4 check now covers both spread sheets.
- `tools/render-pages-demo.js` drives the real UI in headless Electron
  (stubbed bridge, 5-page seed): scratch scribble with zero notebook
  saves, drawing on the right sheet autosaving page 2, spread flips
  1–2 → 3–4 → 5 (end sheet) → back, sidebar hide/show + session flag.
  Screenshots: `docs/shots/scratch-paper.png`, `spread-view.png`,
  `sidebar-hidden.png`.
- Not verified: real tablet pressure on the right sheet / scratch canvas,
  PDF-backed pages in spread (code path shared with single view).
## AI settings + provisioned-key bug fix (2026-12-13, feat/ai-settings)

Root cause of 0.5.0 "AI isn't set up yet" despite provisioning:
Electron derives userData from the package.json top-level name
("mac-notes"; build.productName "MacNotes" only names the .app
bundle), so the app reads ~/Library/Application Support/mac-notes/
while the key was provisioned under .../MacNotes/. Verified locally:
Electron with this package.json reports name=mac-notes and a
mac-notes userData dir. Fix in main/ai.js: config lookup checks the
real userData dir first, then sibling app-data folders (MacNotes,
mac-notes, ...), merging field-by-field; saving AI settings migrates
the merged config into userData; "Remove key" scrubs every candidate
file so a sibling copy cannot resurrect. No app rename (that would
move userData and orphan the library). Defensive parsing also
accepts apiKey/key/token field names, BOM, smart quotes, trailing
commas, nested {"ai": {...}} and a bare-key file; an unreadable or
keyless config file is now diagnosed in Settings instead of the
generic not-set-up message.

Settings -> AI upgrade: provider choice (Gemini /
OpenAI-compatible), API endpoint/base URL, model dropdown +
"Custom model..." free text, API key (blank keeps saved; never
echoed back). Per-provider endpoint/model/key remembered separately
in ai-config.json (0600, backup-excluded). All four AI features run
through the chosen provider: Gemini native generateContent
(x-goog-api-key header, inline_data image) and OpenAI-compatible
/chat/completions (Bearer key, image_url data URI, JSON
response_format with one retry without it for servers that reject
it). Local endpoints (Ollama/LM Studio) work keyless. Explicitly
chosen models are respected (404 reported); the default
gemini-3.5-flash keeps its 404 fallback chain. Provisioned Gemini
key keeps working zero-setup (Gemini + gemini-3.5-flash defaults).

Harness extended with 11 checks (mocked fetch only, fake keys):
provisioned sibling-folder key recognized + used, migration on save
+ remove-scrubs-both, 7 defensive config shapes + broken-file
diagnosis, OpenAI-compatible settings persistence, vision
image_url/Bearer request shape, summarize/chat/flashcards +
response_format retry, 401/404/network errors with key redaction,
provider switching keeps both keys, explicit-model 404 not swapped,
settings validation + full-URL normalization, local keyless
endpoint. Harness 112/112. Screenshots
docs/shots/ai-settings-{light,dark,openai}.png via
tools/render-ai-settings.js (headless Electron, mocked bridge,
DOM assertions on status/provider/endpoint/model/key field),
inspected as images. Not yet verified: a real call with the
provisioned key on the owner's Mac, and a real OpenAI-compatible
endpoint (both mocked here).

## Claude provider + current-model display (2026-12-13, feat/ai-claude)

Based on feat/ai-settings @ 3c67821. Claude (Anthropic) added as a
third provider alongside Gemini and OpenAI-compatible: Anthropic
Messages API (POST {endpoint}/messages, default
https://api.anthropic.com/v1, x-api-key + anthropic-version:
2023-06-01 headers, max_tokens 8192), vision via base64 image
content block (image first, then prompt), model dropdown
(claude-sonnet-4-5 default, claude-haiku-4-5, claude-opus-4-5,
claude-sonnet-4-6) + "Custom model..." free text (dated ids like
claude-sonnet-4-5-20250929 work). All four AI features
(recognize/summarize/chat/flashcards+quiz) run through Claude;
flashcard JSON is prompt-driven and parsed by the existing tolerant
parser. Per-provider endpoint/model/key remembered separately in
ai-config.json (0600, backup-excluded, never echoed/logged, redacted
from errors incl. sk-ant- keys); pasted .../v1/messages URLs reduce
to the base; a provisioned {"anthropicApiKey": "..."}-only file (or
provider:"anthropic") selects Claude zero-setup; local
Anthropic-compatible endpoints work keyless; 401/404/429/529
(overloaded)/refusal/network errors are friendly and name the model.

Model-name display: Settings -> AI now opens with a prominent
"Current model" card naming provider + exact model (e.g. "Claude
(Anthropic) - claude-sonnet-4-5", "This is the model AI tools use -
API key saved"). It updates live as provider/model/custom-model/key
are edited: an unsaved selection says "Not saved yet ... Currently
in use: <saved model>", and typing a key says which model that key
will run once saved. The AI tools dialog header banner also names
the model ("Model: claude-sonnet-4-5 (Claude (Anthropic)) - AI is
ready").

Harness extended with 7 mocked-fetch Anthropic checks (fake key, no
real API call): settings persistence + status model display + 0600 +
no leak, recognize vision request shape (headers, image block,
max_tokens), summarize/chat/flashcards + custom dated model,
401/404/429/529/refusal/network errors with key redaction,
three-provider switching keeps each key/model and removing the
Claude key leaves Gemini/OpenAI intact, anthropicApiKey-only
provisioning + provider alias, local keyless endpoint. Wiring check
now also asserts the Claude provider button, Current model card and
dialog model banner. Harness 119/119. Screenshots
docs/shots/ai-settings-{light,dark,openai,claude}.png via
tools/render-ai-settings.js (headless Electron, mocked bridge; the
Claude shot selects Claude, checks the unsaved-selection note, saves,
and asserts the card names claude-sonnet-4-5 as the model in use
with the key field blank), inspected as images. Not yet verified: a
real Anthropic API call with a real key (mocked here; needs
owner/Mie smoke test).

## 0.6.0 integration (2026-12-13, independent verifier + integrator)

Merged into `main` (0.5.0 @ 22ac30e) in this order, each branch
harness-green on its own first: fix/pinboard-sticky, fix/settings-align,
fix/buttons-icon, feat/profile, feat/vinyl-player, feat/scratch-spread,
feat/room-zones, feat/ai-claude (incl. feat/ai-settings), fix/ai-dialog,
feat/coffee-stats (109/109 on its own) and feat/extras (121/121 on
its own; Drive backup / presentation / handwriting search / custom
paper) — both pushed during integration and included. The repo went
public during integration, so the updater now checks/downloads
unauthenticated: token UI/text removed, main passes no token, and a
live unauthenticated check against GitHub returned up-to-date
(latest v0.5.0 at check time).

Conflicts resolved keeping all features: pill-button CSS union with the
dialog-alignment column; harness check sections unioned (no check
dropped); profile + music settings sanitizers coexisting in
main/storage.js; spread engines (left + right) created with pen
settings and updated on pen-settings change; room zones for vinyl,
flashcards, pen cup, coffee mug and exam badge coexisting (coffee zone
stops before the pen cup; small desk-calendar zone kept so the stack /
cup / mug are not swallowed; exam pill on the desk front); flashcard
library + AI provider settings + AI dialog tabs in one renderer/ai.js
(model banner + configured flag both kept); music + coffee panels both
in index.html; owner-requested removal of the home-room bottom hint
bar (coffee branch's re-added hint dropped).

Integration fixes: Settings shortcuts save — the modal saves
`shortcuts` as an array of {key, action} but main/storage.js required
an object, so every UI save threw into the session-only toast and
getSettings dropped arrays on read. Canonical form is now the
sanitized array; legacy object form migrates. Scratch paper and
zoom-box pen now use the pen-settings pressure curve + stabilization
like the whiteboard. Demo seeds dismiss the first-launch profile
prompt so spread/coffee/settings screenshots are not obscured; the
dialog audit follows the new AI tab flow (tab -> Make flashcards ->
Quiz).

Verification on the merged tree:
- QA harness **188/188 checks passed** (baseline main 101/101; +4 new
  integration checks: shortcuts round-trip, legacy/junk sanitization,
  spread/scratch/zoombox pen glue, room zones + AI tabs/providers
  coexistence + hint bar stays removed).
- Dialog geometry audit (`tools/render-dialog-audit.js`): **AUDIT
  CLEAN** across light/dark/narrow, incl. Settings with profile +
  updater + AI Current model sections.
- AI dialog tab click test (`tools/test-ai-dialog-tabs.js`): **ALL AI
  DIALOG TAB CHECKS PASSED** (configured + not-configured).
- Pages demo assertions passed (scratch saves nothing, right-sheet
  drawing autosaves, spread flips, sidebar toggle); vinyl, room-zones,
  coffee, AI settings and AI panel demos rendered and inspected as
  images (room light/dark with vinyl crate, centred reminders,
  flashcard badge, exam pill; spread view; AI tabs with model banner;
  Settings alignment; study corner timer/stats).
- Offline: no CDN/web fonts in renderer; bundled soundtrack
  (6 opus tracks, 145.7 MB) plays offline; only AI buttons and the
  updater touch the network.

Not verified: real AI calls with real keys (mocked), real tablet
pressure on the right spread sheet / scratch canvas, packaged-app
launch on the owner's Mac (unsigned; right-click -> Open first launch).
## Season + cat + shape beautify QA (2026-12-12, feat/season-cat)

Branch `feat/season-cat` off `main` @ `22ac30e` (release 0.5.0); lands
in a release after 0.6.0. Not merged/released by this work item.

- **Shape beautify** (`renderer/draw.js`): template-matching recogniser
  (arc-length resample + aspect-free normalisation for closed shapes,
  rotation search for arrow/triangle, chord test for lines, corner gate
  so diamonds/houses stay freehand, ambiguity margin). Pen/pencil/ink
  strokes in notebooks and pen strokes on the whiteboard snap on
  release; ✨ Beautify toggle in both toolbars (persisted
  `localStorage['macnotes-beautify']`, default on); one undo restores
  the rough stroke, a second removes it. New clean shape kinds
  arrow/star/heart also added as explicit shape tools; all shape kinds
  render through one `shapeVertices` source (page, thumbnails,
  whiteboard, pin previews, eraser splitting, JSON persistence).
- **Seasonal room** (`renderer/pixel-home.js`): header picker
  (Cozy default / Tet / Christmas / Halloween), manual + persisted.
  Tet: lanterns, peach-blossom branches, falling petals, couplets,
  kumquat tree, red envelope + gold coins. Christmas: garland lights,
  wreath, stockings, pine tree, gifts, falling snow. Halloween:
  pumpkins, bats, cobweb + spider, ghost, drifting leaves.
- **Mochi the cat** (`renderer/room-life.js`, pure logic): click her in
  the room to pet her — synthesized WebAudio meow (no audio files,
  mutable) + bounce/sparkles/notes animation. Treats earned by studying
  (1 per 10 notebook/whiteboard minutes while visible, 1 per 5 distinct
  pages edited per day, deduped); feeding restores fullness/happiness;
  both decay slowly in real time. Panel with bars, Feed/Pet, mute.
  State in `localStorage['macnotes-room-life-v1']` (theme precedent;
  not part of the library backup zip).

Harness extended with 9 checks (section l): recogniser accepts all 7
kinds and rejects scribble/arc/zigzag/diamond/house/tiny; engine
snap + two-step undo/redo + toggle via simulated pointer events;
arrow/star/heart vertices/eraser/JSON; cat seasons/normalize/decay/
mood, pet cooldown, feed rules, study/page treat credit with dedupe;
meow graph with a fake AudioContext (muted = silent); per-theme decor
colours drawn + cat hit zone; app wiring. **111/111 checks passed**
(101 pre-existing + room-life syntax + 9 new).

Screenshots (headless Electron, inspected as images):
`docs/shots/season-tet.png` (Mochi happy + fish bowl),
`season-christmas.png`, `season-halloween.png` (1920x1200),
`shape-beautify.png` (1600x940, rough vs snapped for all 7 kinds +
scribble stays freehand). Regenerate:
`node tools/render-season-cat-demo.js`.

Not verified: real-Mac smoke test (meow audio output, pen feel of
beautify with the Deco 640, header layout with the two new 132px
controls at the owner's window size). Known limits: beautify snaps on
release (no hold-to-preview); a very wide ellipse or a shape drawn in
two strokes will not snap; study minutes count while a notebook/
whiteboard is open and visible, even if idle.
