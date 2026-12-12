# MacNotes

## ⬇️ [Download MacNotes 0.5.0](https://github.com/ashley8127/mac-notes/releases/tag/v0.5.0)

Download `MacNotes-0.5.0-arm64-mac.zip` from the release page, unzip it, then
right-click `MacNotes.app` → **Open** on first launch (unsigned app). Apple
Silicon (arm64) macOS.

A CollaNote-style, local-first note-taking app for macOS. Notebooks, handwriting
with pen-tablet pressure support, PDF annotation, autosave — no account
required, no cloud sync of your notes. Three optional features reach the
network, only as described below: the AI tools send note content to
Google only when you press an AI button, the in-app updater contacts
GitHub to check for / download new releases, and Google Drive backup
(if you set it up) uploads your library zip to your own Drive folder.

## Features
- **Home = pixel-art library room** (`renderer/pixel-home.js`): the room is
  drawn with `fillRect` in a 480×300 scene on a 1920×1200 backing canvas
  (4× supersampled) — chunky indie-game pixels, while room labels are
  crisp semibold-sans pills/nameplates at backing resolution (readable,
  Vietnamese diacritics included), and stepped ambient animation (lamp
  flicker, dust motes, plant sway, mug steam, live clock, cat breathing,
  drifting clouds / twinkling stars). A cozy room — wooden bookshelves
  along the back wall, window daylight, purple sofa with a sleeping cat,
  rug, floor lamp, plant, bunting. Hover lifts/glows objects with an
  English tooltip; clicks bounce/pop into the zone. Only the home room is
  pixel-styled — dialogs, panels and the notebook view keep their style.
  Demo screenshots: `docs/shots/pixel-home-light.png` /
  `pixel-home-dark.png` (regenerate with `node tools/render-pixel-demo.js`). The room
  itself is the navigation (all UI text in English): each bookcase is a shelf
  unit themed by a colour palette (33 curated palettes in
  `renderer/palettes.js`, incl. the owner's Space Cadet) and each notebook is
  a book spine on the shelf (colour/decoration only, no title text on the
  spine; the title shows in the hover tooltip) — click a spine to open it, a nameplate for
  bookcase options, the dashed “+” spine for a new notebook, the hanging sign
  for a new bookcase. The desk calendar opens the Calendar panel, the standing
  office whiteboard (metal frame, caster wheels, marker tray) the Whiteboard, the cork pinboard (mirroring your real sticky notes) the
  Pinboard panel, and the wall clock (live time + open-reminder badge) the
  Reminders panel; panels float over the room with a “Back to room” button.
  Search / settings / day-evening toggle float over the scene; the theme is
  persisted in `localStorage['macnotes-theme']` (evening = navy/plum room,
  moonlight window, lamps glowing).
  - **Bookcase**: create / rename / delete, palette picker, import
    a PDF as a book on the shelf (button or drag & drop from Finder).
  - **Calendar**: month grid, day notes, events (add/delete), quick
    reminder for the selected day.
  - **Whiteboard**: infinite canvas with pan/zoom camera
    (strokes in world coordinates), pen/highlighter/eraser/text/images,
    undo/redo, autosave.
  - **Reminders**: add / toggle / delete with due date-time,
    overdue highlighting.
  - **Pinboard**: stepped wood-frame pegboard-cork board inside
    the rounded panel (washi corners on text stickies, glossy pins, pretty empty state),
    draggable sticky papernotes, pin a picture on white polaroid paper
    (pin only, no washi tape on the photo)
    (older yellow picture notes display white too; text stickies keep their
    colours), draw on a papernote (editor overlay reusing the draw engine).
    Screenshots: `docs/shots/pinboard-light.png` / `pinboard-dark.png`.
- Notebooks: create with cover style/color + paper template/pattern; edit
  later; password lock UI (privacy lock, unlock prompt, re-lock button).
- Pages (A4): thumbnail strip, insert page between pages, page-flip
  animation (CSS 3D, prev/next + Alt+click page edge), page overview grid
  (drag reorder, bookmark tab colors, insert), delete, per-page template.
- Paper templates (`renderer/paper.js`): grid / line / dot / blank / Cornell /
  timetable / todo / weekly, plus subtle decorative patterns (stars, hearts,
  flowers, clouds, cherries, bows) under the handwriting; export composites
  template + pattern + strokes. **Custom paper**: design your own in any
  paper picker (**＋ New custom paper**) — background colour, lined / grid /
  dotted / blank ruling, spacing, line colour and margins, with a live
  preview. Saved templates appear in every picker (✎ to edit/delete);
  pages keep an embedded copy, so editing or deleting a template never
  changes existing pages. Screenshots: `docs/shots/custom-paper-editor.png`,
  `docs/shots/custom-paper-picker.png`.
- Drawing toolbar: pen, pencil, ink pen, highlighter, area eraser
  (erases where it passes, splitting strokes; Size sets its disc), text, image,
  line/rect/circle/triangle shapes, lasso, ruler — all via draw.js `setTool`;
  colors + custom color, sizes, undo/redo, zoom. Zoom box: draggable page
  region with a magnified writing panel. Stickers + washi tape: place, drag,
  rotate, resize, delete (stored in `page.stickers`).
- PDF books: open a book, pages materialise from the PDF and can be annotated;
  add PDF pages to a notebook (button or drag & drop); drop an image on a
  page to insert it.
- Search across notebooks from the header — bookcase/notebook titles,
  page text boxes, and **recognized handwriting** (`page.aiText` from the
  AI recognize tool), labelled ✍️ Handwriting / 📝 Text with the page
  number and a snippet around the match; clicking jumps straight to that
  page. Locked notebooks never contribute page content. Screenshot:
  `docs/shots/handwriting-search.png`. Autosave; export page PNG /
  notebook PDF (template + stickers composited).
- **Presentation mode**: **▶ Present** in a notebook presents its pages
  fullscreen, one at a time (rendered at 2×, next page pre-rendered).
  Click the right/left side or use → / Space / ← (Home/End jump to the
  ends); **Esc** exits and lands back on the last page shown.
  Screenshot: `docs/shots/presentation.png`.
- **AI tools (Gemini)** — the **✨ AI** button in a notebook opens a panel
  with handwriting recognition, page/notebook summary, Q&A chat about the
  notebook, and flashcards + a short quiz. Zero setup for the owner (Mie
  provisions the key file; see "AI features" below). Screenshots:
  `docs/shots/ai-panel.png` / `ai-flashcards.png`.
- Settings: check for updates (see Updating MacNotes below; a quiet
  launch check only dots the Settings button when an update is waiting),
  **Google Drive backup** (connect once, auto-upload after changes,
  Back up now, restore from a Drive list — see "Google Drive backup"
  below), custom paper templates, export library zip, auto-backup
  toggle + folder display, shortcut mapping for the Deco 640's 8
  hardware keys (click slot, press combo, map to undo/redo/tools/new
  page/…). Page version history list + restore per page.
  Screenshot: `docs/shots/drive-settings.png`.
- Backend details: library search covers bookcase/notebook titles, page
  text boxes and recognized handwriting; reminder notifications fire
  natively at due time (once only,
  persisted); settings in `settings.json`, whole-library ZIP backup manual or
  auto (daily + on quit); page version history keeps one snapshot per page
  per day (newest 30). Notebook password lock is a **privacy lock, not
  encryption** — page files on disk remain plain JSON. Drawing tool names +
  stroke formats are documented at the top of `renderer/draw.js`.

Deferred (not in this round): two-page spread view. Out of scope:
lecture audio recording.

## AI features (Gemini)

Open any notebook and tap **✨ AI** (top right, next to Export PNG):

- **✍️ Recognize handwriting** — renders the current page to an image and
  transcribes it with Gemini vision, in the original language of the
  notes. The text shows in an editable panel with **Copy** and
  **Insert as text box on page**; it is also saved with the page
  (`page.aiText`) so the other AI tools can use it.
- **📝 Summarize** — summary of this page or the whole notebook (scope
  picker at the top of the panel), from text boxes + recognized text.
- **💬 Ask a question** — chat panel that answers questions about the
  notebook's content.
- **🃏 Flashcards & quiz** — flip-card viewer (click to flip, prev/next,
  shuffle) plus a short multiple-choice quiz with answer reveal,
  explanations and a final score.

If a page/notebook has no text yet, Summarize / Ask / Flashcards offer
to **recognize the current page first** instead of failing. Every tool
has loading and error states (rate limit, offline, bad key, ...).

**Privacy:** note content is sent to Google only when an AI button is
pressed — nothing is sent in the background. The API key stays on the
Mac, is never shown in the UI, and is excluded from library backup zips.

**Setup — nothing for the owner to do.** Mie provisions the key directly
on the Mac after install. Settings only shows the status
("AI is set up ✓" / "AI isn't set up yet — ask Mie to set it up for
you") with an optional field to change the key. If no key file exists,
the AI panel shows that same friendly message instead of demanding a
key.

For Mie (provisioning): get a free Gemini API key from Google AI Studio
(https://aistudio.google.com/apikey), then write it to the app data
folder over SSH — never commit it to this repo:

```sh
mkdir -p ~/Library/Application\ Support/MacNotes
cat > ~/Library/Application\ Support/MacNotes/ai-config.json <<'EOF'
{"geminiApiKey": "PASTE_KEY_HERE"}
EOF
chmod 600 ~/Library/Application\ Support/MacNotes/ai-config.json
```

The model is `gemini-3.5-flash`, with an automatic fallback chain
(`gemini-2.5-flash`, then `gemini-2.0-flash`) if a model returns 404.
An optional `"model"` field in `ai-config.json` overrides the head of
the chain. Screenshots regenerate with `node tools/render-ai-demo.js`
(mocked Gemini — no network, no key).

## Status (2026-12-12)
- **Backend v1: done.** Data layer + IPC for all 5 library zones
  (bookcase / calendar / whiteboard / reminds / pinboard), drawing engine
  with pen pressure, PDF open + annotate, autosave, export PNG/PDF.
- **UI round 2: built on `feat/frontend`** (owner's chosen direction):
  isometric library-room home, pink pastel bento, light/dark, palette/cover/
  paper pickers, all 5 zones usable, notebook view with full toolbar, page
  flip + overview + insert-between, stickers/washi, zoom box, backup/
  shortcut settings, password-lock and version-history UI. Coded against the
  round-2 backend contract (palettes, covers, paper, PDF books, search,
  calendar events, pin pictures/strokes, infinite-whiteboard camera,
  insert/bookmark/template, export/settings, versions, lock) with graceful
  fallbacks where an older preload lacks a method. Merged to `main` 2026-12-12 after verifier review
  (headless checks: `node --check`, id/API cross-checks, harness); not yet
  visually verified in Electron.
- **Round 4 (0.4.0, 2026-12-12):** pixel-art library room home (only the
  home is pixel-styled; dialogs/panels/notebook keep their style) with
  semibold (600) sans room labels/tags/nameplates, full-English
  defaults/demo/UI, Calendar tag by the desk calendar, UI-glitch fixes
  (unclipped dialog footers/buttons, balanced paper/cover pickers with
  crisp previews, sticky-note draw dialog tool/ink rows), and a restyled
  pinboard (white polaroid picture paper, incl. legacy yellow picture
  notes; text stickies keep their colours). Merged to `main` after
  independent verifier integration check (harness 56/56); screenshots in
  `docs/shots/`.
- **0.4.1 polish (2026-12-12):** smaller, dead-centred "+" add-notebook
  glyph on shelves (spine slot + empty shelf); desk-calendar day number
  centred (letter-spacing compensation for room labels); uniform top
  bar (search / status / + Bookcase / Settings / Day-Evening all the
  same width and height); smaller palette dots under shelves; floor
  plant is now a pot of tulips and the shelf decor vase is a glass vase
  with lilies; no heart motif on spines (tiny diamond instead); brand
  line reads "your cozy workspace"; highlighter is lighter and
  perfectly even — strokes paint opaque on a per-colour layer composited
  once at fixed alpha (multiply), so overlaps never darken and text
  underneath stays readable, on screen and in PNG/PDF export.
  Harness 56/56; screenshots
  `docs/shots/pixel-home-{light,dark}.png`, `topbar-{light,dark}.png`.
- **0.4.2 polish (2026-12-12):** removed the ambient dust-mote
  particles that read as stray dots scattered over the shelves and
  furniture, and removed every heart from the room decoration (above
  "An empty shelf", on the + Bookcase sign, desk mug and sofa pillow —
  tiny diamonds instead). Lamp flicker, sleeping cat, mug steam and
  plant sway stay. Bookcase nameplates are smaller and tidier with
  much less corner rounding. Harness 56/56; screenshots
  `docs/shots/pixel-home-{light,dark}.png`.
- **0.4.3 polish (2026-12-12):** book spines are fully clean — the
  lock icon (locked notebooks) and "P" badge (PDF books) at the
  spine foot are gone; locked/PDF state still shows in the hover
  tooltip. Harness 56/56; screenshots
  `docs/shots/pixel-home-{light,dark}.png`.
- **0.4.4 polish (2026-12-12):** zone caption tags (Calendar,
  Whiteboard, Pinboard, Reminders) removed from the room; duplicate
  top-bar "+ Bookcase" button removed (Ready kept); exactly one glass
  lily vase; no decorative fake spines — a spine exists only for a
  real notebook, in its color; washi tape removed from pinned
  picture notes (pin only); eraser is now a normal area eraser
  (partial stroke erase, undo + export consistent); sofa/table moved
  left; hanging "+ Bookcase" sign lowered so it is not clipped.
  Harness 66/66; screenshots `docs/shots/pixel-home-{light,dark}.png`,
  `pinboard-light.png`, `eraser-area.png`.
- **0.4.5 palettes (2026-12-12):** nine owner-supplied palettes added
  (33 total; none duplicated an existing palette): Sakura Night,
  Sakura Cafe, Buttercup Sky, Peony Garden (keeps all six reference
  colours), Pantone Collage, Burgundy Blossom, Berry Coast, Coral
  Sunset, Hot Fuchsia Sky. Screenshot `docs/shots/palette-picker.png`
  (regenerate with `node tools/render-palette-picker.js`).
  Harness 66/66.
- **0.5.0 AI features (2026-12-12):** Gemini handwriting recognition /
  summary / Q&A chat / flashcards + quiz behind the notebook **✨ AI**
  button; key provisioned by Mie in `ai-config.json` (owner never types
  a key; Settings shows status + optional change field); content sent
  to Google only on AI button presses; backup zips exclude the key
  file. Screenshots `docs/shots/ai-panel.png`,
  `docs/shots/ai-flashcards.png`. Merged to `main` after verifier
  review; a real-key smoke test on the owner's Mac is still pending.
- **0.5.0 in-app updater (2026-12-12):** Settings → **Check for
  updates** checks GitHub Releases for `ashley8127/mac-notes` (quiet
  launch check only dots the Settings button), downloads the release
  zip with progress + byte-count/SHA-256 verification, checks the new
  bundle's identity/version, then swaps it in with a hidden backup
  that is removed after a successful launch (rollback on failure).
  The private repo needs a one-time fine-grained GitHub token
  (Contents: Read-only, this repo only), stored encrypted in
  `updater-token.json` and excluded from library backups — see
  "Updating MacNotes" below. Screenshots
  `docs/shots/updater-settings-light.png`,
  `docs/shots/updater-settings-dark.png`. Merged to `main` after
  verifier review.
- Harness 101/101 for 0.5.0 (updater with mocked network/filesystem +
  AI with mocked Gemini; no real API calls in tests).
- Packaged build: `MacNotes-0.5.0-arm64-mac.zip` (macOS arm64, unsigned).

## Install
1. Download and unzip `MacNotes-0.5.0-arm64-mac.zip` → `MacNotes.app`.
2. The app is unsigned, so on first launch **right-click the app → Open**
   (don't double-click), then confirm **Open** in the dialog. If macOS
   still blocks it: System Settings → Privacy & Security → **Open Anyway**.
3. Optionally drag `MacNotes.app` into `/Applications`.
4. Pen input is built for a graphics tablet (tested design target:
   XP-Pen Deco 640) — install the tablet driver, then draw with pressure.

## Updating MacNotes
MacNotes is unsigned, so it cannot use the usual Squirrel auto-updater.
Instead it updates itself from GitHub Releases:

1. **Check** — Settings → **Check for updates** asks the GitHub Releases
   API for the latest `ashley8127/mac-notes` release and compares it with
   the running version. A quiet check also runs a few seconds after
   launch; if an update is waiting it only puts a dot on the Settings
   button (no popup), and it stays silent when there is no token or no
   network.
2. **The repository is private**, so GitHub hides its releases from
   unauthenticated requests (the API answers 404). Update checks
   therefore need a GitHub token, pasted once in Settings (steps below).
   Without one, the check explains this instead of failing mysteriously.
3. **Update** — when a newer version exists, Settings shows its version,
   a release-notes snippet and the download size. **Update to x.y.z**
   downloads the release zip with a progress bar, verifies the byte
   count (and the SHA-256 digest when GitHub provides one), unpacks it,
   and checks the new bundle really is MacNotes at that version
   (Info.plist version + bundle id + executable) before touching
   anything.
4. **Swap with a safety net** — the current app is renamed to a hidden
   `.MacNotes-backup-<date>.app` next to it, the new bundle takes its
   place, the quarantine flag is stripped, and MacNotes relaunches.
   The backup is deleted automatically once the new version has
   launched successfully, so a build that crashes on launch never
   strands you. Any failure before or during the swap leaves the old
   app untouched or restores it, with a plain-language error. Your
   library data is never part of the update.
5. Manual fallback always works: download the zip from the release
   page, unzip, and replace `MacNotes.app` yourself.

### One-time token setup (owner)
1. On GitHub: **Settings → Developer settings → Personal access tokens
   → Fine-grained tokens → Generate new token** (the
   **Create a token on GitHub…** button in MacNotes Settings opens this
   page).
2. **Repository access: Only select repositories →
   `ashley8127/mac-notes`**. No other repository needs access.
3. **Permissions → Repository permissions → Contents: Read-only.**
   Nothing else is required; do not grant write access.
4. Pick an expiration you are comfortable with, generate the token, and
   copy it (GitHub shows it once).
5. In MacNotes: **Settings → Check for updates**, paste the token into
   the token field, and press **Save token**. MacNotes checks for
   updates right away.
6. The token is stored only on that Mac — encrypted via the macOS
   Keychain (Electron `safeStorage`) when available, in
   `updater-token.json` inside the app data folder with owner-only
   permissions. It is **never included in library backups**, never
   shown again in the UI, and is only ever sent to `api.github.com`
   (it is stripped from the redirect that serves the actual download).
   **Remove saved token** in Settings deletes it locally; revoke it on
   GitHub as well if the Mac is lost or the token leaks. When it
   expires, MacNotes says so and you paste a fresh one.

Screenshots: `docs/shots/updater-settings-light.png` /
`updater-settings-dark.png` (regenerate with
`node tools/render-updater-settings.js`).

## Google Drive backup

Optional, off until you set it up. MacNotes uploads the same
whole-library zip as the manual export to a folder in **your** Google
Drive (default `MacNotes Backups`), named
`macnotes-backup-<yyyy-mm-dd>-<hhmmss>.zip`:

- **Auto-backup** (toggle in Settings): about 45 seconds after the last
  library change, one upload; a change made just before quitting is
  caught on next launch. Offline or other failures are shown in
  Settings and retried a few times — nothing crashes, and your notes
  are never blocked by backup.
- **Back up now** uploads immediately. **Restore from Drive…** lists
  the zips in the folder; restoring replaces the library, keeps a
  local safety copy (`before-restore-<timestamp>.zip` in the app data
  folder, never itself backed up), and leaves this Mac's credentials
  (Drive sign-in, AI key, updater token) untouched.
- **Privacy:** the Google scope is `drive.file` only — MacNotes can
  see and touch just the folder/files it creates, never the rest of
  your Drive. (So let MacNotes create the backup folder itself; a
  same-named folder you made by hand in Drive is invisible to it and
  it will create its own.) Your OAuth client secret and tokens live in
  `drive-config.json` / `drive-tokens.json` (owner-only, chmod 600),
  are **excluded from every backup zip**, and are never shown in the
  UI. Disconnect in Settings forgets the sign-in and revokes it.

### One-time setup (owner, ~5 minutes)

You create your own Google OAuth client — no shared credentials, and
nothing to paste anywhere except MacNotes Settings:

1. Go to the [Google Cloud Console](https://console.cloud.google.com/),
   sign in with the Google account whose Drive should hold backups,
   and create a project (any name, e.g. `MacNotes`).
2. **APIs & Services → Library → Google Drive API → Enable.**
3. **APIs & Services → OAuth consent screen**: choose **External**,
   fill in an app name (e.g. `MacNotes`) and your email, save. Under
   **Test users**, add your own Google account. (The app stays in
   "Testing" — that is fine for personal use; Google may show an
   "unverified app" warning at sign-in, which you accept once via
   **Advanced → Go to MacNotes**. Note: while the consent screen is in
   Testing, Google expires refresh tokens after 7 days, so you may
   need to press **Connect** again weekly. Publishing the consent
   screen — **Publish app** — removes that expiry; with only the
   `drive.file` scope it does not need Google verification for your
   own account.)
4. **APIs & Services → Credentials → Create credentials → OAuth
   client ID → Application type: Desktop app.** Name it `MacNotes`,
   create it, and copy the **client ID** and **client secret**.
5. In MacNotes: **Settings → Google Drive backup**, paste the client
   ID and secret, keep or rename the Drive folder, turn on
   **Auto-backup to Drive** if you want it, and press
   **Connect Google Drive**. Your browser opens Google sign-in;
   approve, and the tab says "Connected". Back in MacNotes, press
   **Back up now** once to see the first zip land in Drive.

Screenshot: `docs/shots/drive-settings.png` (regenerate all extras
shots with `node tools/render-extras-demo.js`).

## Development workflow & QA
- Work is split by task, one branch each: `feat/frontend`,
  `feat/backend`, `test/qa`.
- A separate verifier agent reviews each branch (re-runs tests, reads the
  code) and only then merges into `main`. No branch merges without the
  verifier's approval.
- Automated harness: 101/101 checks passing (syntax, storage API, organizer
  API, draw engine, PDF.js, IPC coverage, packaging, A4, English UI,
  white picture paper, updater logic with mocked network/filesystem,
  AI with mocked Gemini). Living report: `docs/TEST-REPORT.md`.
- Not yet verified on a real Mac: actual pen pressure on macOS, native
  file dialogs, PDF pixel rendering, and persistence in
  `~/Library/Application Support/MacNotes`. First real-Mac test is the
  owner's smoke test (draw with the pen, open + annotate a PDF, export).

## Roadmap
1. Owner smoke-tests 0.5.0 on a real Mac (pixel room, flip, pen pressure,
   AI tools with the provisioned key, in-app update check).
2. Two-page spread view (deferred).
3. Polish: known small issues from the verifier's list (id validation,
   undo/redo init guard, sort order, IPC error surfacing, date checks).

## Storage (local-first)
Everything lives under the app's userData directory
(`~/Library/Application Support/MacNotes/` on macOS). No cloud sync, no
account. Nothing leaves the machine in the background except the
updater's quiet GitHub release check (and only once a token is saved);
note content goes to Google only when you press an AI button, and the
updater contacts GitHub when you check for / install an update.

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
custom-papers.json              ({papers: [{id, name, bg, style, spacing,
                                  lineColor, marginLeft/Right/Top/Bottom}]})
drive-config.json               ({clientId, clientSecret, folderName,
                                  autoBackup, lastBackupAt, ...} — chmod 600,
                                  excluded from library backups)
drive-tokens.json               (Google OAuth tokens + account email —
                                  chmod 600, excluded from library backups)
before-restore-<timestamp>.zip  (safety copy kept before a Drive restore;
                                  local only, excluded from backups)
updater-token.json              (GitHub token for update checks, encrypted,
                                  owner-only; excluded from library backups)
updater-pending.json            (update backup marker; also excluded)
ai-config.json                  ({geminiApiKey, model?} — provisioned by Mie,
                                 chmod 600, excluded from backup zips)
```

A page JSON holds its strokes (pen/highlighter, with pressure per point),
text boxes, images, stickers/washi, bookmark color, template and
`aiText` (handwriting recognized by the AI panel, when present); unknown
fields are preserved on save. Everything is plain files, so a notebook can be
inspected or backed up with Finder. Old data files without the newer fields
load with defaults (default palette/cover/paper, no bookmark, blank template,
whiteboard camera at origin). The notebook password lock stores only a
salted scrypt hash in `meta.json` and gates the storage API while locked —
again, a privacy lock, not encryption. Library backup zips this whole
directory (system `zip`) except `updater-token.json`,
`updater-pending.json`, `ai-config.json`, `drive-config.json`,
`drive-tokens.json` and `before-restore-*.zip`; local auto-backup
writes `macnotes-backup-<yyyy-mm-dd>.zip` to the configured backup
folder once a day and on quit, and Google Drive backup (when set up)
uploads the same zip to Drive shortly after changes. A page/notebook
using custom paper embeds a snapshot of the spec (`paper.custom` /
`page.paperCustom`), so it renders even if the saved template in
`custom-papers.json` is later edited or deleted.

## How it works
Three layers, no build step (vanilla JS + HTML/CSS):

- **Main process (`main.js`)** — Electron app lifecycle, creates the
  `BrowserWindow` (1280×860, `preload.js`, `contextIsolation` on,
  `nodeIntegration` off), a minimal native menu (Edit / View / Window), and
  all `ipcMain.handle` channels, plus the in-app updater
  (`main/updater.js`: GitHub Releases check, verified download, bundle
  swap with backup/rollback, quiet launch check) and the Google Drive
  backup watcher/debounce. It never touches the filesystem directly for
  notes: storage channels delegate to `main/storage.js` (bookcases /
  notebooks / pages / assets / search / custom papers), organizer
  channels to `main/organizer.js` (calendar / whiteboard / reminders /
  pinboard), AI channels to `main/ai.js` (Gemini; key read from
  `ai-config.json` in userData, never returned to the renderer) and
  Drive channels to `main/drive.js` (OAuth loopback + PKCE, resumable
  upload, restore; client secret/tokens never returned to the
  renderer), all with `baseDir = <userData>` (the MacNotes folder
  itself).
- **Preload (`preload.js`)** — exposes one object, `window.macNotes`, via
  `contextBridge`: `macNotes.storage.*` (bookcases/palettes,
  notebooks/covers/paper/books, pages/insert/bookmarks/templates/versions,
  lock/unlock, search, settings, library export),
  `macNotes.organizer.*` (day notes, calendar events, whiteboard, reminders,
  pinboard notes/pictures),
  `macNotes.dialog.*` (open PDF / open image), `macNotes.export.*`
  (save page PNG, export notebook PDF), `macNotes.updater.*` (update
  check/install state and progress; the saved GitHub token itself never
  crosses into the renderer), `macNotes.ai.*` (status, optional
  key change, recognize / summarize / chat / flashcards),
  `macNotes.drive.*` (Drive backup status/config/connect/backup/
  list/restore; secret and tokens never cross into the renderer).
  The renderer has no Node access.
- **Renderer (`renderer/`)** — `index.html` (layout + element IDs the app
  code binds to), `styles.css` (pink pastel + evening-dark themes, isometric room), and plain
  scripts loaded in order: `palettes.js` (33 bookcase palettes), `paper.js`
  (templates + decorative patterns), `draw.js` (all tools, undo/redo, zoom),
  `pdf.js` (PDF.js rendering + annotation), `storage.js` (renderer-side
  wrapper around `window.macNotes`), `ai.js` (AI panel + Settings AI
  section), `app.js` (wires sidebar, pages,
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
