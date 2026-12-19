# CozyInk

## ⬇️ [Download CozyInk 1.4](https://github.com/ashley8127/mac-notes/releases/tag/v1.4.0)

**macOS (Apple Silicon):** download `CozyInk-1.4.0-arm64-mac.zip`, unzip,
then right-click `CozyInk.app` → **Open** on first launch (unsigned app).
**Windows (x64):** download `CozyInk-1.4.0-win-x64.exe` and run it. The
installer is unsigned, so Windows SmartScreen may warn on first run —
click **More info → Run anyway**. It installs per-user (no admin needed)
with Start-menu/desktop shortcuts.
Existing MacNotes installs update in-app to CozyInk with a per-file delta
(only changed files, hash-verified — see Updating CozyInk); your library,
settings and downloaded music are kept exactly as they were. On Windows,
in-app Update downloads the new installer and runs it for you.
Focus music is link-based: paste a YouTube or direct audio link in the
player and CozyInk downloads it once, then plays offline. YouTube links
download audio-only with the yt-dlp bundled inside the app — nothing
extra to install — and there is no bundled soundtrack.

CozyInk (formerly MacNotes) is a local-first note-taking app for macOS
and Windows. Notebooks, handwriting with pen-tablet pressure support,
PDF annotation, autosave — no account required, no cloud sync of your
notes. Three optional features reach the network, only as described
below: the AI tools send note content to your chosen AI provider only
when you press an AI button, the in-app updater contacts GitHub to check
for / download new releases, and Google Drive backup (if you set it up)
uploads your library zip to your own Drive folder.

## Features
- **Home = pixel-art library room** (`renderer/pixel-home.js`): the room is
  drawn with `fillRect` in a 480×300 scene on a 1920×1200 backing canvas
  (4× supersampled) — chunky indie-game pixels, while room labels are
  crisp semibold-sans pills/nameplates at backing resolution (readable,
  Vietnamese diacritics included), and stepped ambient animation (lamp
  flicker, dust motes, plant sway, mug steam, live clock, cat breathing,
  drifting clouds / twinkling stars). A cozy room — wooden bookshelves
  along the back wall, window daylight, purple sofa with a sleeping cat,
  rug, floor lamp, plant, bunting. Shading follows the owner's
  reference demo: cast wall/floor shadows, wood grain, bevelled
  frames, deep shelf cavities, pleated curtains/lampshade and fabric
  folds (the gramophone artwork itself is unchanged). Hover
  lifts/glows objects with an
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
  for a new bookcase. Desk objects are separate zones (each lifts on
  hover with its own tooltip; the desk body and mug open nothing): the
  desk calendar opens the Calendar panel, the book/card stack (badge =
  saved set count) the **Flashcard sets** library, the pen cup the
  **Pen settings** dialog, and the coffee mug the **Study corner**
  (stats + timer); an exam-countdown pill on the desk front opens the
  Calendar too. The standing office whiteboard (metal frame,
  caster wheels, marker tray) opens the Whiteboard, the cork pinboard
  (mirroring your real sticky notes) the Pinboard panel, the wall
  clock board — vertically centred on the window beside it — the
  Reminders panel, and the vinyl record crate under the whiteboard the
  Focus music player; panels float over the room with a “Back to room” button.
  Screenshots: `docs/shots/pen-settings.png` /
  `docs/shots/flashcard-library.png` (regenerate with
  `node tools/render-room-zones-demo.js`).
  Search / settings / day-evening toggle float over the scene; the theme is
  persisted in `localStorage['macnotes-theme']` (evening = navy/plum room,
  moonlight window, lamps glowing).
  - **Bookcase**: create / rename / delete, palette picker, import
    a PDF as a book on the shelf (button or drag & drop from Finder).
  - **Calendar**: month grid, day notes, events (add/delete), quick
    reminder for the selected day, and an **exam countdown**: add exams
    (name + date) and the nearest one shows on the desk in the room
    (“ESP · 12 days”, then “tomorrow” / “today!”), updating daily;
    clicking the badge opens the Calendar. Screenshots:
    `docs/shots/exam-countdown-room.png` /
    `docs/shots/exam-countdown-calendar.png`.
  - **Coffee cup (study corner)**: click the mug on the desk for study
    stats (notebooks/pages, pages edited today/this week, study time
    today/this week/all time, streak days, flashcard sets made,
    study time by category, last-7-days bars, recent sessions) and a
    study timer — plain stopwatch/countdown, with **Pomodoro
    focus/break cycles as an optional toggle**. The **study category
    is picked by hand** in the timer (choose an existing one or add
    your own, e.g. a subject name); it is not tied to whichever
    notebook is open, and sessions logged before categories existed
    stay as they were, shown under **Uncategorized**. Subjects can be
    renamed (past sessions follow the new name) or deleted (recorded
    time stays in the stats) right in the timer panel, each with its
    own colour and a weekly goal you tick as achieved or not achieved
    (the tick resets each new week; the week's study hours still show
    beside the subject); tapping a subject starts the timer with it.
    The subject leaderboard ranks study time by subject only — older per-notebook
    heartbeat time is lumped into **Uncategorized**. Sessions feed
    the stats, completion sends a gentle notification, and the mug
    steams harder while it runs.
    Screenshot: `docs/shots/coffee-study-panel.png`.
  - **Whiteboard**: infinite canvas with pan/zoom camera
    (strokes in world coordinates), pen/highlighter/eraser/text/images,
    undo/redo, autosave.
  - **Flashcard sets**: a small library on the desk — folders (books)
    each hold about 10 sets, like files in a folder. Create, rename and
    delete folders (deleting one moves its sets to **Loose sets**, it
    never deletes cards), and inside a folder add your own set: pick a
    title and a **colour**, then type cards in any mix of formats —
    one line each (`word : meaning` with a single colon,
    `word - meaning`, or a Tab between word and meaning), a 3-line
    block (word / meaning / example) or the 4-line block (word /
    pronunciation / meaning / example), block cards split by a blank
    line. A guide, a live preview and an "X cards ready" count sit by
    the Save button, which is always clickable: an invalid save says
    what is wrong right beside it and selects the first bad line
    instead of sitting silently disabled. Typed title/cards/colour
    auto-save as a per-folder draft (Cancel or closing keeps it;
    reopening **+ New set** restores it, Discard draft removes it),
    and a saved set returns to its folder wearing a **NEW** label.
    Vocabulary cards flip word + pronunciation → meaning + example,
    tinted with the set colour. AI-generated flashcard/quiz sets are
    saved too and listed under Loose sets with card/quiz counts and
    date; Study re-opens the flip cards + quiz, Delete removes a set.
    Storage is renderer-local (like the theme):
    `localStorage['macnotes-flashcard-sets']` (newest first, max 200)
    plus `localStorage['macnotes-flashcard-folders']`, so sets are not
    part of the library backup zip. Sets saved by older versions
    (front/back only) open unchanged under Loose sets. Screenshots:
    `docs/shots/flashcard-folders.png` / `flashcard-folder.png` /
    `flashcard-new-set.png` / `flashcard-new-set-error.png` /
    `flashcard-folder-new.png` / `flashcard-study.png` (regenerate
    with `node tools/render-flashcard-folders-demo.js`).
  - **Pen settings** (pen cup): smoothness/stabilization, pressure
    sensitivity (0–200% around the mouse midpoint), and min/max width
    (% of pen size), with a live preview stroke. Persisted in
    `localStorage['macnotes-pen-settings']`; defaults reproduce the
    original widths. Stabilization + pressure apply at capture time
    for pen/pencil/ink pen (notebook incl. both spread sheets, sticky-note,
    whiteboard, scratch paper and zoom-box pen),
    and each stroke snapshots its min/max width (`stroke.pen`) so old
    strokes never re-render differently.
  - **Reminders**: add / toggle / delete with due date-time,
    overdue highlighting.
  - **Pinboard**: stepped wood-frame pegboard-cork board inside
    the rounded panel (washi corners on text stickies, glossy pins, pretty empty state),
    draggable sticky papernotes (drag a note's corner to resize it —
    the text scales with the note and the size is remembered), pin a
    picture on white polaroid paper
    (pin only, no washi tape on the photo)
    (older yellow picture notes display white too; text stickies keep their
    colours), draw on a papernote (editor overlay reusing the draw engine).
    Screenshots: `docs/shots/pinboard-light.png` / `pinboard-dark.png`.
  - **Focus music**: click the vinyl crate (colourful sleeves + a black
    disc, under the whiteboard beside the tulips; hover tooltip “Focus
    music”). There is no bundled soundtrack — paste a **YouTube link**
    or a **direct audio URL** (mp3/ogg/m4a…) into the player and
    MacNotes downloads the audio once to this Mac
    (`music-user/` in the app-data folder), then plays it **fully
    offline**. YouTube links are downloaded audio-only by the
    **yt-dlp bundled inside the app** (nothing to install), with the
    video's real title and duration and a visible download progress;
    if a download fails, the player says why in plain words and
    tapping the track retries it. Audio files you already have can
    also be imported (drag-drop or picker, copied in for offline
    play; originals untouched). Track list, play/pause, next/prev, stop, seek/progress,
    volume, shuffle and loop (off / playlist / one track); the vinyl
    disc spins in the panel, the mini player and the room while
    playing. Playback continues while navigating (mini player bar on
    every view). Removing a track deletes its downloaded file;
    Spotify/SoundCloud-style embed pages and playlist files cannot be
    downloaded and are badged “Unsupported”. Links, volume,
    loop/shuffle and the last track persist in `settings.json`;
    downloaded files are excluded from library backups (they can be
    re-downloaded from the saved links). Screenshots:
    `docs/shots/vinyl-room-light.png` / `vinyl-room-dark.png` /
    `vinyl-player.png` (regenerate with `node tools/render-vinyl-demo.js`).
    Everything except the AI tools works offline — no web fonts or CDN;
    the quiet update check fails silently without network.
- Notebooks: create with cover style/color + paper template/pattern; edit
  later; password lock UI (privacy lock, unlock prompt, re-lock button).
- Pages (A4): thumbnail strip (hide/show with the **☰ Pages** button or
  ⌘\; remembered for the session), insert page between pages, page-flip
  animation (CSS 3D, prev/next + Alt+click page edge + scroll over the
  page — a zoomed page pans first, then turns at the edge; scrolling
  past the last page adds a fresh page and turns to it; the corner
  folds never block ink while a drawing tool is active), page overview grid
  (drag reorder, bookmark tab colors, insert), delete, per-page template.
  **📖 Spread** shows two facing pages like an open book — pairs (1,2),
  (3,4), …, an odd last page sits alone — and both sheets stay fully
  editable; prev/next flips a whole spread. **📝 Scratch paper** (toolbar,
  next to History) opens a rough-work sheet right of the page: draw/erase
  with the current pen, Clear/close buttons, never saved into the notebook.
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
  **per-tool size memory**: pen / pencil / ink pen / highlighter / eraser each
  remember their own Size (slider + preview dot follow the current tool on
  switch; persisted in `localStorage['macnotes-tool-sizes']`, so e.g. a 10 pen
  and a 20 eraser stay 10 and 20 across restarts),
  line/rect/circle/triangle/arrow/star/heart shapes, lasso, ruler — all via
  draw.js `setTool`;
  **✨ Shape recognition** (toggle in Settings and the notebook +
  whiteboard toolbars, persisted, **off by default** so handwriting like
  "o" and "i" stays exactly as drawn): when on, a rough circle /
  rectangle / triangle / line / arrow / star / heart drawn freehand with
  the pen snaps to the clean shape on release (template matching in
  `renderer/draw.js`). Undo once restores the rough stroke, undo again
  removes it.
  Screenshot: `docs/shots/shape-beautify.png`.
  colors + custom color, sizes, undo/redo, zoom. Zoom box: draggable page
  region with a magnified writing panel. Stickers + washi tape: place, drag,
  rotate, resize, delete (stored in `page.stickers`).
  template + pattern + strokes.
- Drawing toolbar: pen, pencil, ink pen, calligraphy pen, highlighter,
  area eraser (erases where it passes, splitting strokes; Size sets its
  disc), text, image, line/rect/circle/triangle shapes, lasso, ruler — all
  via draw.js `setTool`; colors + custom color, sizes, undo/redo, zoom.
  Zoom box: draggable page region with a magnified writing panel. Stickers
  + washi tape: place, drag, rotate, resize, delete (stored in
  `page.stickers`).
- **Text boxes** (1.0): with the Text tool, one click on the page places a
  text box and typing starts immediately (Enter = new line). While a box is
  selected, a formatting cluster takes the middle of the zoom row (colour
  swatches stay left and set the text colour, page zoom stays right): font
  (Sans / Serif / Rounded / Mono plus bundled offline OFL handwriting and
  calligraphy fonts — Patrick Hand, Mali, Itim, Fuzzy Bubbles, Great Vibes,
  Dancing Script, licences in `renderer/assets/fonts/`), size A−/A+ and a
  10–72 slider, left/centre/right alignment, and a **Spacing** popover with
  line-spacing (1.0–2.2) and letter-spacing sliders. Drag the ⠿ handle on
  top to move a box; drag its bottom-right corner to change width (text
  re-wraps, height auto-grows). Clicking outside deselects — the text sits
  on the page like ink; clicking it brings the box and cluster back. Font,
  size, alignment, spacing, width, position and colour persist per box
  (`renderer/text-box.js`), and PNG/PDF export renders them as on the page.
  **Duplicate** (button in the cluster, or Cmd+D) copies a box with all
  formatting kept; Cmd+C / Cmd+V copy-pastes a box across pages.
  Demo screenshots regenerate with `node tools/render-textbox-demo.js`.
- **Code boxes** (1.1): the **Code** tool beside Text places a code box on
  the page (click, then type). C++, Python, Java, JavaScript, HTML, CSS and
  SQL get syntax highlighting (own lightweight tokenizer in
  `renderer/code-box.js`, no bundled library), line numbers, Tab indent,
  auto-closing brackets and auto-indent. While selected, the zoom-row
  cluster offers language, size A−/A+, **Copy** and **▶ Run**; drag the ⠿
  handle to move, the corner to change width. Run shows **Output** under
  the box: JavaScript runs in a sandboxed worker with a timeout, HTML/CSS
  preview in place, and Python/C++/Java/SQL use the compilers already on
  the Mac via `main/code-runner.js` (spawned with an argument array, never
  a shell; 5s timeout, capped output, clear error when a compiler is
  missing). Code, language, size, position, width and output persist per
  page (`page.codeBoxes`), and PNG/PDF export renders the highlighted box
  with line numbers.
- **Calligraphy pen** (C): five nibs — Flat, Italic, Brush pen, Chisel
  marker, Pointed flex (picker appears in the toolbar). Flat-style nibs are
  directional (broad across the nib edge, hairline along it), pressure
  widens/deepens, and the ink colour shifts along the stroke with writing
  speed: slow writing lays deep, saturated ink, fast flicks go lighter and
  hue-shifted. Width + colour are baked per point, so reload, thumbnails
  and PNG/PDF export show the exact gradient.
- **Clipboard paste**: Cmd+V pastes an image onto the page — whitespace /
  screenshot borders are auto-trimmed, the image is resized to fit, and it
  lands movable (drag) and resizable (⤡). Text paste into text boxes is
  untouched.
- **Custom sticker library**: Sticker → “Create sticker from a picture”
  (upload or Cmd+V), crop with sliders, optional simple background removal
  (edge flood-fill, best on a plain backdrop), then save to **My stickers**
  and reuse on any page. The library lives in `settings.json`
  (`customStickers`, validated/capped in `main/storage.js`), so it rides
  along in library backups. Image/reading maths is in
  `renderer/ink-reading.js` (pure, harness-tested).
- **Reading mode** (📖 Read): fullscreen-ish book view of the notebook with
  a 3D leaf page-turn and a synthesized paper sound (WebAudio noise, no
  audio asset; 🔊/🔇 toggle, remembered). Turn with ←/→/Space, swipe, the
  ‹ › buttons, scrolling, or clicking a page edge; Esc exits back to the page you
  stopped on. Pages render through the same composite as PNG export.
  Screenshots: `docs/shots/calligraphy.png`, `sticker-library.png`,
  `reading-mode.png` (regenerate with `node tools/render-ink-reading-demo.js`).
- PDF books: open a book, pages materialise from the PDF and can be annotated;
  add PDF pages to a notebook (button or drag & drop); drop an image on a
  page to insert it.
- Search across notebooks from the header — bookcase/notebook titles,
  page text boxes, and **recognized handwriting** (`page.aiText` from the
  AI recognize tool; matching ignores case and diacritics, so a
  no-diacritics query still finds Vietnamese handwriting), labelled
  ✍️ Handwriting / 📝 Text with the page number and a snippet around
  the match; clicking jumps straight to that
  page. Locked notebooks never contribute page content. Screenshot:
  `docs/shots/handwriting-search.png`. Autosave; export page PNG /
  notebook PDF (template + stickers composited).
- **Presentation mode**: **▶ Present** in a notebook presents its pages
  fullscreen, one at a time (rendered at 2×, next page pre-rendered).
  Click the right/left side or use → / Space / ← (Home/End jump to the
  ends); **Esc** exits and lands back on the last page shown.
  Screenshot: `docs/shots/presentation.png`.
- **AI tools (Gemini / Claude / OpenAI-compatible)** — the **✨ AI** button in a
  notebook opens a panel with handwriting recognition, page/notebook
  summary, Q&A chat about the notebook, and flashcards + a short quiz.
  Zero setup for the owner (Mie provisions the Gemini key file), and
  Settings → AI can switch provider, API endpoint, model (dropdown +
  custom) and key. See "AI features" below. Screenshots:
  `docs/shots/ai-panel.png` / `ai-flashcards.png` /
  `ai-settings-light.png` / `ai-settings-dark.png` /
  `ai-settings-claude.png` / `ai-settings-openai.png`.
- **Profile**: first launch offers to create one (name, optional photo
  or initial avatar, accent colour; "Later" is remembered, never nags).
  Edit/delete any time in Settings; the accent tints the app and a chip
  by the MacNotes wordmark shows who's signed in. Stored locally in
  `settings.json`. Exported notebook PDFs (and page PNGs) carry a small
  footer on every page — "This notebook was created by \<name\>!" — and
  no footer at all when there is no profile. Screenshots:
  `docs/shots/profile-create-dialog.png`, `profile-settings.png`,
  `profile-pdf-footer.png`.
- **AI tools (Gemini)** — the **✨ AI** button in a notebook opens a panel
  with handwriting recognition, page/notebook summary, Q&A chat about the
  notebook, and flashcards + a short quiz. Zero setup for the owner (Mie
  provisions the key file; see "AI features" below). Screenshots:
  `docs/shots/ai-panel.png` / `ai-flashcards.png`.
- **Flashcards & spaced repetition** — **🃏 Study** in a notebook (due
  count on the button): persistent decks per notebook, saved from AI
  flashcards (**💾 Save deck for review**) or typed by hand. 3D flip
  card, drag/swipe (→ Know, ← Don't know) and keyboard (Space flip,
  ←/→ browse, 1–4 grade). SM-2-lite scheduling (again = back in
  10 min, then 1d → 6d → interval × ease), due counts + review queue,
  and one gentle notification a day when cards are due — never during
  quiet hours (default 22:00–08:00, editable in the study dialog).
  Screenshots: `docs/shots/study-home.png` / `study-session.png`.
- **Share a notebook** — **🔗 Share** packs the notebook (pages,
  assets, cover, its flashcard deck) into one `.macnotes` file to send
  any way you like, with a QR code carrying the import info (title,
  pages, file name, checksum). No hosted link — MacNotes stays
  local-first. **📥 Import** (share dialog, bookcase options, or
  Settings) lands it as a brand-new notebook; locked notebooks can't
  be shared until unlocked. Screenshot: `docs/shots/share-qr.png`.
- **Story export** — **📱 Story** frames the current page as a pretty
  1080×1920 (9:16) PNG: gradient theme (pink/lavender/mint/cream/
  navy), washi tape, caption, and a MacNotes + profile-name footer.
  Screenshots: `docs/shots/story-export.png` / `story-sample.png`.
- **Seasonal room** (`renderer/room-life.js`): a header picker dresses
  the pixel room — Cozy default, **Tet** (lanterns, peach-blossom
  branches with falling petals, red couplets, kumquat tree), Christmas
  (garland lights, wreath, stockings, pine tree, falling snow),
  Halloween (pumpkins, bats, cobweb, ghost) — manual choice, persisted
  in `localStorage['macnotes-room-life-v1']`. The cat asleep on the
  sofa is room decoration only (breathing + Zzz, no interaction).
  Screenshots: `docs/shots/season-tet.png`, `season-christmas.png`,
  `season-halloween.png` (regenerate with
  `node tools/render-season-cat-demo.js`).
- **Study tools** (`renderer/study.js` pure logic + app.js UI):
  - **Semester goals** pinned as cards on the Pinboard (title, target,
    unit, progress bar, +/- steppers, drag to move, edit/delete); reaching
    the target stamps the goal achieved and fires a fireworks celebration.
  - **Timed mock exam** (Pinboard or notebook header): pick a saved
    quiz/flashcard set or a notebook (one blank-answer page per notebook
    page), set a time limit, answer with a question navigator, and the
    exam auto-submits at time up. Choice questions score automatically;
    blank answers show the expected text for self-marking. Results are
    saved with recent-attempt history. Sets come from the AI panel
    ("Save set for mock exam") or manual entry (`Q:` / `A)` / `Answer:` /
    `Why:` blocks, or `Front :: Back` flashcards).
  - **Auto table of contents** (notebook header, Contents): built from
    page titles, markdown/large-text headings and first text boxes, with
    a Regenerate button; clicking an entry jumps to its page.
  - **Weekly study timetable** (Pinboard header): Mon-Sun drag-and-drop
    hour grid (06:00-23:00, click a cell to add, click a block to edit).
    Every block syncs a reminder for its next session - moving or
    deleting the block moves or deletes that reminder.
  Screenshots: `docs/shots/goals-pinboard.png`, `goals-fireworks.png`,
  `timetable.png`, `mock-exam.png`, `mock-exam-review.png`,
  `toc-panel.png` (regenerate with `node tools/render-study-demo.js`).
  notebook, flashcards + a short quiz, and a visual mind map. Zero setup
  for the owner (Mie provisions the key file; see "AI features" below).
  Screenshots: `docs/shots/ai-panel.png` / `ai-flashcards.png` /
  `ai-mindmap.png`.
- **🏆 Journey (badges + mood diary)** — the **Journey** button in the
  room header opens achievement badges (study streaks/days, pages,
  flashcards reviewed, focus-timer hours, mood check-ins) with progress
  bars; each unlocked badge places a pixel decoration in the library
  room (sprout, monstera, star rug, pink lamp shade, wall art, cat toy,
  fairy lights, ...). The same panel holds a focus timer (15/25/45 min)
  and a **mood diary**: daily smiley check-in with an optional note and
  a month calendar with mood colors/faces. A gentle, dismissible
  "How are you feeling today?" prompt appears in the room until today's
  check-in is saved. Screenshots: `docs/shots/journey-badges.png` /
  `mood-diary.png` / `room-decorations.png`.
  notebook, flashcards + a short quiz, and a study advisor that builds
  a revision plan from the notebook, exam dates and flashcards. Zero
  setup for the owner (Mie provisions the key file; see "AI features"
  below). Screenshots: `docs/shots/ai-panel.png` / `ai-flashcards.png` /
  `ai-advisor.png`.
- Settings: check for updates (see Updating CozyInk below; a quiet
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
- **Subject leaderboard** (🏆 Ranking, top bar): subjects ranked by
  study time from timer sessions (hand-picked category), podium + list,
  **This month / All time** toggle. Older per-notebook heartbeat time
  in `activity.json` is lumped into **Uncategorized**.
  Screenshot: `docs/shots/leaderboard.png`.
- **Morning quote**: a motivational quote card (bundled English +
  Vietnamese quotes, `renderer/quotes.js`) on the first open each day,
  with a shuffle button; can be turned off on the card or in Settings.
  The calendar also shows the quote of the selected day, with Copy.
  Screenshot: `docs/shots/morning-quote.png`.
- Settings: check for updates (see Updating CozyInk below; a quiet
  launch check only dots the Settings button when an update is waiting),
  export library zip, **scheduled versioned backups** (every 1/3/6/12/24h
  while the app is open; keeps the last 24 versions + one per day for
  7 days; version list with storage size, back-up-now, prune, restore —
  restore makes a safety copy first — and delete), morning-quote toggle,
  screenshot: `docs/shots/backup-settings.png`,
  shortcut mapping for the Deco 640's 8 hardware keys (click slot, press
  combo, map to undo/redo/tools/new page/…). Page version history list +
  restore per page.
- Backend details: library search covers bookcase/notebook titles and page
  text boxes; reminder notifications fire natively at due time (once only,
  persisted); settings in `settings.json`, whole-library ZIP backup manual or
  scheduled-versioned (see above; backup zips never contain the backups
  folder itself, the updater token, or the AI key); page version history keeps one snapshot per page
  per day (newest 30). Notebook password lock is a **privacy lock, not
  encryption** — page files on disk remain plain JSON. Drawing tool names +
  stroke formats are documented at the top of `renderer/draw.js`.

Out of scope: lecture audio recording.

## AI features (Gemini / Claude / OpenAI-compatible)

Open any notebook and tap **✨ AI** (top right, next to Export PNG):

- **✍️ Recognize handwriting** — renders the current page to an image and
  transcribes it with the provider's vision model, in the original
  language of the
  notes. The text shows in an editable panel with **Copy** and
  **Insert as text box on page**; it is also saved with the page
  (`page.aiText`) so the other AI tools can use it.
- **📝 Summarize** — summary of this page or the whole notebook (scope
  picker at the top of the panel), from text boxes + recognized text.
- **💬 Ask a question** — chat panel that answers questions about the
  notebook's content.
- **🃏 Flashcards & quiz** — flip-card viewer (click to flip, prev/next,
  shuffle) plus a short multiple-choice quiz with answer reveal,
  explanations and a final score. Each generated set is saved to the
  Flashcard sets library on the desk stack (see above).
  explanations and a final score. Flipping a card counts toward the
  Journey flashcard badges.
- **🗺️ Mind map** — turns the page/notebook into a structured mind map
  (AI returns a validated node tree): interactive radial or tree layout,
  drag to pan, scroll/buttons to zoom, click a branch node to fold it,
  **Export PNG**, or **Save into notebook** to place the map image on
  the current page.
  explanations and a final score.
- **🧭 Study advisor** — chat that suggests what to study and builds a
  day-by-day revision plan from the notebook text (text boxes +
  recognized handwriting), exam dates/countdown found in the calendar
  (events, day notes, reminders) or notebook metadata, and flashcard
  due counts / weak areas when a saved deck exists. Suggested prompts
  ("Make me a 7-day revision plan", "What should I study today?", ...);
  replies follow the language you write in (or of your notes), and any
  plan can be copied, saved as a text box on the current page, or
  pinned to the pinboard. Missing exam/flashcard data is stated, never
  invented. Screenshot: `docs/shots/ai-advisor.png`.

If a page/notebook has no text yet, Summarize / Ask / Flashcards / Mind map offer
to **recognize the current page first** instead of failing. Every tool
has loading and error states (rate limit, offline, bad key, ...).

**Privacy:** note content is sent to your chosen AI provider only when
an AI button is pressed — nothing is sent in the background. The API
key stays on the Mac, is never shown in the UI, and is excluded from
library backup zips.

**Setup — nothing for the owner to do, and free only.** Mie provisions
the free-tier Gemini key directly on the Mac after install (defaults:
Gemini, `gemini-3.5-flash` — if that model is unavailable on the key,
the app falls back automatically to `gemini-2.5-flash`, then
`gemini-2.0-flash`), and Settings shows "AI is set up ✓". No paid
model or service is ever the default or required: the Claude and
OpenAI-compatible options below are bring-your-own-key only, used
only if the owner explicitly switches to them. If no key
exists, the AI panel shows a friendly "ask Mie to set it up" message
instead of demanding a key.

**Settings → AI (optional, for switching providers):** a prominent
**Current model** card at the top always names the exact model AI
tools will use (e.g. "Claude (Anthropic) · claude-sonnet-4-5"); it
updates live while you edit provider/model/key, and the AI tools
dialog header names the model too. Provider choice (Gemini /
Claude (Anthropic) — key from console.anthropic.com, models
`claude-sonnet-4-5` (default), `claude-haiku-4-5`, `claude-opus-4-5`,
`claude-sonnet-4-6` / OpenAI-compatible — OpenAI, OpenRouter, Ollama,
LM Studio, ...), API endpoint/base URL, model (dropdown of sensible
defaults plus "Custom model…" free text), and API key (blank keeps
the saved key; local endpoints usually need none). Each provider's
endpoint/model/key are remembered separately in `ai-config.json`
(0600, excluded from backups). Handwriting recognition needs a
vision-capable model (all listed Claude models are).
Screenshots: `docs/shots/ai-settings-light.png`,
`ai-settings-dark.png`, `ai-settings-claude.png`,
`ai-settings-openai.png` (regenerate with
`node tools/render-ai-settings.js`, mocked bridge — no network, no key).
A Claude key can also be provisioned as `{"anthropicApiKey": "..."}`
in the same file (selects Claude + `claude-sonnet-4-5` by default).

For Mie (provisioning): get a free Gemini API key from Google AI Studio
(https://aistudio.google.com/apikey), then write it to the app data
folder over SSH — never commit it to this repo. **The real userData
folder is `mac-notes`, not `MacNotes`** (Electron derives it from the
package.json `name`; `build.productName` only names the .app bundle —
writing only to `MacNotes/` was the 0.5.0 "AI isn't set up yet" bug;
the app now checks both folders, but provision to the real one):

```sh
mkdir -p ~/Library/Application\ Support/mac-notes
cat > ~/Library/Application\ Support/mac-notes/ai-config.json <<'EOF'
{"geminiApiKey": "PASTE_KEY_HERE"}
EOF
chmod 600 ~/Library/Application\ Support/mac-notes/ai-config.json
```

The default model is `gemini-3.5-flash`, with an automatic fallback
chain (`gemini-2.5-flash`, then `gemini-2.0-flash`) if it returns 404.
An optional `"model"` field in `ai-config.json` picks a specific model
instead (its 404 is reported, not silently swapped). Screenshots
regenerate with `node tools/render-ai-demo.js` (mocked — no network,
no key).
The model is `gemini-3.5-flash`, with an automatic fallback chain
(`gemini-2.5-flash`, then `gemini-2.0-flash`) if a model returns 404.
An optional `"model"` field in `ai-config.json` overrides the head of
the chain. Screenshots regenerate with `node tools/render-ai-demo.js` and
`node tools/render-achieve-demo.js` (mocked Gemini/wellness — no
network, no key).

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
- **AI settings + provisioned-key fix (2026-12-13, in 0.6.0):** 0.5.0 said "AI isn't set up yet" because Electron
  userData is `~/Library/Application Support/mac-notes` (package.json
  name) while the key was provisioned under `MacNotes/`; the app now
  checks both folders (and migrates on save), plus Settings → AI
  gained provider (Gemini / OpenAI-compatible), endpoint, model
  dropdown + custom model, and key fields. Harness 112/112 (mocked
  fetch, both providers). Screenshots `docs/shots/ai-settings-*.png`.
- **Claude provider + current-model display (2026-12-13, in 0.6.0):** Claude (Anthropic) added as a
  third AI provider (Messages API, vision, model dropdown + custom);
  Settings → AI shows a prominent Current model card naming the
  exact model in use, live-updated while editing, and the AI tools
  dialog header names the model too. Harness 119/119 (mocked fetch,
  all three providers). Screenshot `docs/shots/ai-settings-claude.png`.
- **0.5.0 in-app updater (2026-12-12):** Settings → **Check for
  updates** checks GitHub Releases for `ashley8127/mac-notes` (quiet
  launch check only dots the Settings button), downloads the release
  zip with progress + byte-count/SHA-256 verification, checks the new
  bundle's identity/version, then swaps it in with a hidden backup
  that is removed after a successful launch (rollback on failure).
  (The repo was private then and needed a GitHub token; it is public
  now, so 0.6.0 checks/downloads unauthenticated with no token — see
  "Updating CozyInk" below.) Screenshots
  `docs/shots/updater-settings-light.png`,
  `docs/shots/updater-settings-dark.png`. Merged to `main` after
  verifier review.
- **App icon + primary-button polish (in 0.6.0):** the packaged app
  now has its own icon — a cherry blossom (sakura) in thin white line
  work on a deep-red rounded square (`build/icon.icns` / `icon.png` /
  `icon.svg`, wired via `build.mac.icon` in `package.json`; regenerate
  with `node tools/make-icon.js`, preview
  `docs/shots/app-icon-sakura.png`) instead of the default Electron
  atom. Primary pill buttons (Export PDF, Create notebook, …) centre
  their label themselves with a clean opaque gradient edge, and the
  notebook header stays on one row down to 900px; before/after audit
  screenshots `docs/shots/buttons-{before,after}-*.png` (regenerate
  with `node tools/render-buttons-demo.js [prefix]`).
- **1.4 (2026-12-19):** MacNotes is now **CozyInk**, and there is a
  **Windows version** (NSIS installer, per-user, in-app Update downloads
  and runs the new installer; Ctrl shortcuts; bundled Windows yt-dlp;
  code boxes use Windows compilers from PATH/usual install folders).
  Existing Mac installs update in-app as before (delta, hash-verified)
  and keep all data — the internal data folder and app id are unchanged.
- **1.3 (2026-12-17):** pen size goes up to **40** with a stable,
  flicker-free size label/preview, and every drawing tool (pen, pencil,
  ink pen, highlighter, eraser) **remembers its own size** across
  restarts. The page-flip corner no longer blocks writing at the bottom
  of the page while a drawing tool is active; **scroll up/down** to
  move between pages, and scrolling past the last page adds a new one.
  Inserted images keep their **original aspect ratio and size** like
  pasted ones. Saved flashcard sets can be edited card by card
  (**Edit cards**: add / edit / delete) without losing Know marks.
  Page-turn scrolling needs a **deliberate scroll** (small scrolls and
  trackpad momentum no longer flip pages), and erasing on dense pages
  is **smoother** (repaints batch to animation frames).
- **1.2 (2026-12-16):** weekly subject goals are now a simple
  **Achieved / Not achieved** tick you set yourself (no numeric target;
  it resets each new week, weekly study hours still shown). Pinboard
  notes resize by dragging their corner, text scaling with the note.
  Flashcards can be marked **Know / Still learning** while studying,
  with x/y known progress, study-unknown-only mode, reset, and ticks in
  the card list. Pen input: a hovering pen only moves the cursor and
  never inks — touching the tablet writes, light touches draw, fast
  strokes keep every sample, and **Pen sensitivity** in Settings tunes
  the pressure curve. **Shape recognition** (auto-circle/straighten)
  now has a clear toggle in Settings and the pen toolbar, **off by
  default** so handwriting stays exactly as drawn.
- **1.1 (2026-12-14):** subject colours use the softer **Pastel
  macaron** palette (subjects on the old defaults move to the matching
  pastel slot, custom-picked colours stay). Tap a subject's colour
  dot to pick from 20 Pastel macaron swatches. Also: study **subjects**
  can be renamed and deleted
  (rename carries past study time to the new name), each subject has its
  own colour and an optional weekly goal with a progress bar, tapping a
  subject starts the timer with it, and the leaderboard ranks by subject
  only. Text boxes can be duplicated (Duplicate button / Cmd+D) and
  copy-pasted across pages (Cmd+C / Cmd+V), formatting kept. Achievement
  decorations can be placed/stored from Journey and now do something when
  clicked in the room (photo frame, watering plants, glow toggles, cat
  play/nap, recent notebook, trophy stats). Page turns flip one leaf
  around the spine with a moving shadow, and dragging a page corner
  flips by hand. **Add code** puts a highlighted code box on the page
  (C++/Python/Java/JavaScript/HTML/CSS/SQL) with Copy and Run output.
  PDF pages keep their original aspect ratio instead of stretching to
  A4. The calendar shows the quote of the selected day with Copy.
- **1.0 (2026-12-14):** notebook **text boxes** — one click with the
  Text tool places a box; selecting it puts font, size, alignment
  and Spacing (line/letter) controls on the zoom row. Ten fonts,
  including six bundled handwriting/calligraphy faces with full
  Vietnamese diacritics (Patrick Hand, Mali, Itim, Fuzzy Bubbles,
  Great Vibes, Dancing Script; OFL, offline). Drag to move, corner
  drag re-wraps with auto height, and PNG/PDF export matches the
  page. Manual flashcard sets are forgiving to
  type — `word : meaning` (single colon), `word - meaning`,
  Tab-separated, 3-line blocks without pronunciation, and the old
  4-line template all parse, mixed in one paste. Save is always
  clickable with a live "X cards ready" count; problems are
  explained in red beside Save with the first bad line selected.
  Drafts auto-save per folder and restore on reopen, Cancel returns
  to the folder, and a saved set lands back in its folder with a
  NEW label.
- **0.9 (2026-12-14):** Focus music YouTube downloads now run on a
  **yt-dlp bundled inside the app** (pinned version, fetched and
  SHA-256-verified at build time into
  `Contents/Resources/bin/yt-dlp`; never committed to the repo).
  Pasting a YouTube link downloads **audio-only** for offline play,
  with the real title/duration, visible progress, and plain-language
  errors with tap-to-retry. Direct audio links and local-file import
  (drag-drop + picker) work as before; no other UI changes. Because
  the bundled downloader is new, the 0.8 → 0.9 delta update is
  larger than usual (one-time, ~38 MB before compression); later
  code-only updates are small again.
- **0.8 (2026-12-14):** notebook toolbar regrouped into five segmented
  pill clusters on one line (Export PNG/PDF in one Export menu; only
  the selected segment is pink, flush with its cell). Study-time
  stats gain a Day/Week/Month/Year chart plus a monthly calendar
  heatmap (click a day for its sessions). Focus music: play-button
  gradient is a single clipped circle again, and you can import audio
  files you already have (drag-drop or picker, copied in for offline
  play). Journey badge unlocks show a red dot on the Journey button
  and a NEW label instead of a toast; clicking the badge highlights
  its decor in the room. The home window is clickable: today's
  forecast for an area you choose (Open-Meteo, no key), and the
  scenery outside the window follows the real weather with animation.
- **0.7.10 (2026-12-14):** home-room shadows fixed — the reminders
  board's cast shadow now fits the clear wall beside the bookcases
  and hugs the board instead of being cut off behind them, the
  gramophone and record stack cast a proper soft floor shadow, and
  the standing whiteboard's shadow follows the room's window light
  (soft band left + below the board, thin post shadows, contact
  shadow under each foot) instead of a solid offset slab. The
  Focus music panel is now explicitly opaque (solid card
  background, no fade-in) with more readable small text in both
  themes, instead of showing the room through it.
  Gramophone artwork unchanged.
- **0.7.9 (2026-12-14):** Tet kumquat tree and Christmas pine redrawn
  to the owner's picked design 2 — tall airy kumquat with visible
  branching trunk, sparse leaf clusters, shaded oranges and a red
  patterned pot; full conical pine with blue garland swags, red
  bows, gold bells, candy canes, snowflakes, gold star and a red
  patterned pot with gifts. Gramophone artwork unchanged.
- **0.7.8 (2026-12-14):** floor-lamp shade redrawn with the clean
  dark-brown outline, pleats and brass socket from the approved
  reference demo; whiteboard cast shadow is now one soft mauve-grey
  band offset left + down instead of the striped gradient.
  Gramophone artwork unchanged.
- **0.7.7 (2026-12-14):** home-room textures matched to the approved
  reference demo — fine continuous wood grain on frames, desk and
  floor planks (grain stays inside each plank), soft wide cast
  shadows on the wall, and fine low-contrast cork speckle on the
  reminders + pinboard boards. Gramophone artwork unchanged.
- **0.7.6 (2026-12-13):** study category picked by hand (not tied to
  the open notebook; old sessions kept as Uncategorized); home room
  shading synced to the reference demo (gramophone unchanged) and cat
  care mode removed (cat stays as decoration); handwriting search
  matches without diacritics; Drive auto-backup no longer triggers on
  local backup/music folders; presentation page-flip race fixed.
  Focus music is now link-based — the bundled
  soundtrack playlist and the separate music pack are removed
  (their files are cleaned off the Mac on first launch). Paste a
  YouTube link or a direct audio URL in the player; MacNotes
  downloads it once and plays it offline. The gramophone, vinyl
  crate and player UI are unchanged.
- **0.7.5 (2026-12-13):** delta-update wiring fix — 0.7.4 shipped the
  per-file delta engine but the install path never called it, so
  updates silently took the light zip. 0.7.5 tries the delta first
  (hash-verified, music never re-downloaded) and falls back to the
  light package on any failure; a harness check now pins the wiring.
  Note: 0.7.4 → 0.7.5 itself downloads the light package once (the
  0.7.4 binary cannot apply a delta); deltas start with the first
  update **from** 0.7.5.
- **0.7.4 (2026-12-13):** delta-update engine (per-file, hash-verified;
  music never re-downloaded — wired into the install path in 0.7.5,
  see above), light update package + separate music pack,
  writing reaches all four page edges at every zoom (double-zoom canvas
  fix), play icon optically centred (ink centre +2.3 → +0.9 grid units).
- **0.7.3 (2026-12-13):** Settings ends with a cute "Support the little creator" section with the creator's MoMo/VietQR code.
- **0.7.2 (2026-12-13):** only the disc on the gramophone spins
  while music plays — the leaning disc in the record stack stays
  still; pause icon redrawn as symmetric filled bars centred in
  its round button (play/prev/next/stop audited for centring).
- **0.7.1 (2026-12-13):** regression fix — restores the exact 0.6.7
  room (golden gramophone + record stack), one-row header and
  notebook toolbar that the 0.7.0 merge duplicated, and replaces
  every emoji/stock UI icon added by the new features with the
  hand-drawn icon set. New features only add; nothing approved
  changes. Reviewed + tested independently before release.
- **0.7.0 (2026-12-13):** flashcard folders (~10 sets per folder,
  set colours, template input — word / pronunciation / meaning /
  example, blank line between cards, ESP-style), 3D flip cards +
  spaced repetition, share notebook (file/QR) + story image export,
  shape-beautify, seasonal room (Tet sakura fall), interactive cat,
  semester goals on the pinboard, timed mock exams, auto table of
  contents, weekly timetable, calligraphy pens, clipboard paste,
  custom sticker library, reading mode, achievement badges unlocking
  room decor, mood diary, AI mind map + study-advisor chatbot in AI
  tools, subject ranking, scheduled versioned backups, morning quote
  card. Fixes: room vinyl record spins while music plays, two more
  bundled soundtrack tracks, play icon centred, Deco 640 shortcut
  combo capture, PDF export footer watermark with the real profile
  name. Harness **264/264**.
- **0.6.7 (2026-12-13):** record stack moved tight against the
  gramophone cabinet.
- **0.6.6 (2026-12-13):** owner-approved golden gramophone artwork
  (background removed, horn facing right, far left of the room, record
  stack tight on its right, spinning-disc marker + music notes while
  playing); "An empty shelf" label removed from empty bookcase shelves.
- **0.6.5 (2026-12-13):** gramophone redrawn from scratch in the room's
  own pixel style (pastel brass horn facing right, wooden cabinet with
  pink diamond inlay, record stack tight on its right, spinning-disc
  marker + music notes while playing) — no pasted artwork; focus-music
  progress + volume sliders aligned on one grid (same left/right edges,
  times at both ends); panel scrollbar hidden, track-list scrollbar
  slim/inset, repeat icon redrawn with filled arrowheads.
  Harness **189/189**.
- **0.6.4 (2026-12-13):** gramophone artwork restyled to fit the room
  (defringed — no white halo — shading flattened and recoloured into
  the room's pastel wood/honey palette, soft room-brown outline;
  regenerate with `python3 tools/restyle-gramophone.py`); focus-music
  panel icons redrawn chunkier (note, shuffle, repeat, volume) with
  panel layout fixes; reminders + flashcard badge digits centred in
  their badges; whiteboard surface clean blank white (grey sheen
  removed). Harness **189/189**.
- **0.6.3 (2026-12-13):** the room gramophone is now the owner's own
  pixel artwork (background removed, flipped so the horn faces right),
  record stack tight against its right side, spinning-disc marker +
  music notes while playing; new app icon — deep-red solid sakura on
  pale pink (owner-picked option 5); highlighter toolbar icon redrawn;
  save status sits at the head of the header row, beside Prev.
- **0.6.2 (2026-12-13):** hand-drawn icon set across the whole app
  (`renderer/icons.js`, one line style) — music player (note, shuffle,
  repeat, volume, transport, disc), toolbar tools, panels, headings,
  buttons; stock/emoji UI icons removed (user stickers unchanged).
  Harness **189/189**, dialog audit clean.
- **0.6.1 (2026-12-13):** owner demo-feedback fixes — calendar panel no
  longer clips/overflows at the right edge; washi tape removed from
  pinboard sticky notes (push-pin only); the focus-music corner is now
  an antique gramophone (brass horn facing right, spinning disc +
  music notes while playing) with a stack of records beside it, far
  left of the room; sakura app icon redrawn clean with no overlapping
  elements. Harness **188/188**, dialog audit clean.
- **0.6.0 (2026-12-13):** room zones (centred reminders board, desk
  calendar / flashcard stack / pen cup / coffee mug as separate zones,
  exam-countdown pill, bottom hint bar removed), flashcard sets library,
  pen settings, vinyl focus-music player with the bundled offline
  soundtrack, Create Profile + export footer, scratch paper, pages
  sidebar toggle, two-page spread, sakura app icon + pill-button polish,
  Settings/dialog alignment audit, pinboard sticky-note modal fix, AI
  provider choice (Gemini / Claude / OpenAI-compatible) with
  endpoint/model/key + Current model card, AI tools dialog tabs, exam
  countdown + coffee-cup study stats/Pomodoro timer, Google Drive
  backup (own OAuth client, free), presentation mode, handwriting
  search, custom paper templates, the Settings shortcuts save fix
  (array vs object), and unauthenticated updates now that the repo is
  public (no GitHub token). Harness **188/188** on the merged
  tree (mocked network/filesystem; no real API calls in tests), dialog
  geometry audit clean, AI tab click test passed.
- Packaged build: `MacNotes-0.6.0-arm64-mac.zip` (macOS arm64, unsigned,
  ~260 MB with the bundled soundtrack).

## Install
**macOS:** download and unzip `CozyInk-1.4.0-arm64-mac.zip` →
`CozyInk.app`. The app is unsigned, so on first launch **right-click the
app → Open** (don't double-click), then confirm **Open**. If macOS still
blocks it: System Settings → Privacy & Security → **Open Anyway**.
Optionally drag `CozyInk.app` into `/Applications`. Updating from
MacNotes in-app keeps your data; the app folder may keep its old
`MacNotes.app` name until you rename it — the app itself is CozyInk.

**Windows:** run `CozyInk-1.4.0-win-x64.exe`. It is unsigned, so
SmartScreen may show "Windows protected your PC" — click **More info →
Run anyway**. Per-user install, no admin rights needed; uninstalling
keeps your library data.

Pen input is built for a graphics tablet (design target: XP-Pen Deco
640) — install the tablet driver, then draw with pressure. Shortcuts use
Cmd on macOS and Ctrl on Windows. Code boxes run through compilers
already on the computer (Python / C++ / Java / SQLite); on Windows that
means e.g. Python from python.org, MinGW-w64/LLVM for C++, a JDK for
Java — CozyInk looks on PATH and in the usual install folders.

## Updating CozyInk
MacNotes is unsigned, so it cannot use the usual Squirrel auto-updater.
Instead it updates itself from GitHub Releases:

1. **Check** — Settings → **Check for updates** asks the GitHub Releases
   API for the latest `ashley8127/mac-notes` release and compares it with
   the running version. A quiet check also runs a few seconds after
   launch; if an update is waiting it only puts a dot on the Settings
   button (no popup), and it stays silent when there is no network.
2. **No token needed** — the repository is public, so update checks
   and downloads are unauthenticated. (Older versions asked for a
   GitHub token because the repo was private; that field is gone.)
3. **Delta update (from 0.7.5)** — when a newer version exists, Settings
   shows its version, a release-notes snippet and the download size.
   Each release publishes a **manifest**
   (`MacNotes-<version>-manifest.json`) listing every file in
   `MacNotes.app` with its size and SHA-256, plus a **delta zip**
   (`MacNotes-<version>-delta-from-<previous>.zip`) holding only the
   files whose hash changed since the previous release. The updater
   downloads the manifest, hashes the installed bundle, diffs the two,
   and downloads only the delta zip: every file is verified against
   the manifest before anything is touched, the files about to change
   are backed up under the app-data folder, new files are written
   (temp + rename), removed files deleted, and the result re-verified
   before relaunch. A code-only update is therefore a few hundred KB
   instead of the full zip (measured 0.7.4 → 0.7.5: 8 changed files,
   delta zip 85,909 bytes + manifest 97,076 bytes = 182,985 bytes
   total, vs the 105,802,366-byte light zip and 343,790,998-byte
   full zip — though that particular step still downloads the light
   zip once, per the note below; the delta asset is what an update
   **from** 0.7.5 of this size would download).
   Downloaded focus music lives outside the bundle
   (`music-user/` in the app-data folder), so updates never touch or
   re-download it. Manifest format:
   `{ "format": 1, "version": "x.y.z", "files": [
   { "path": "Contents/…", "size": N, "sha256": "…", "mode": 420 },
   { "path": "…", "type": "symlink", "target": "…" } ] }`
   with bundle-relative paths; delta zip entries use the same paths.
4. **Fallbacks** — if there is no delta for the installed version
   (skipped releases), the manifest is unreadable, the delta does not
   cover every differing file, or anything fails mid-apply (the
   backup is restored first), the updater falls back to the **app
   zip** (older releases: the light zip first, then the full zip). The zip swap keeps the current
   app as a hidden `.MacNotes-backup-<date>.app` next to it until the
   new version has launched successfully, strips the quarantine flag,
   and relaunches. Any failure leaves the old app untouched or
   restores it, with a plain-language error. Your library data is
   never part of the update, and downloaded music is excluded from
   library backups. (The 0.7.3 → 0.7.4 transition used the light zip
   once, because 0.7.3 predates the delta updater and kept its code
   inside `app.asar`; 0.7.4 → 0.7.5 also uses the light zip once,
   because 0.7.4 shipped the delta engine but its install path never
   called it. From 0.7.5 on, updates are deltas with the app zip
   as fallback.)
5. Manual fallback always works: download the app zip from the
   release page, unzip, and replace `MacNotes.app` yourself. Your
   downloaded music and saved links stay in the app-data folder.
6. Release tooling: `node tools/build-release.js --prev-bundle
   <previous MacNotes.app> --prev-version <x.y.z>` builds the app
   zip, manifest and delta zip into `dist/` and prints their sizes.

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
- Automated harness: 111/111 checks passing (syntax, storage API, organizer
  API, draw engine, PDF.js, IPC coverage, packaging, A4, English UI,
  white picture paper, updater logic with mocked network/filesystem,
  AI with mocked Gemini). Living report: `docs/TEST-REPORT.md`.
- Not yet verified on a real Mac: actual pen pressure on macOS, native
  file dialogs, PDF pixel rendering, and persistence in
  `~/Library/Application Support/mac-notes`. First real-Mac test is the
  owner's smoke test (draw with the pen, open + annotate a PDF, export).

## Roadmap
1. Owner smoke-tests 0.5.0 on a real Mac (pixel room, flip, pen pressure,
   AI tools with the provisioned key, in-app update check).
2. Two-page spread view (deferred).
3. Polish: known small issues from the verifier's list (id validation,
   undo/redo init guard, sort order, IPC error surfacing, date checks).

## Storage (local-first)
Everything lives under the app's userData directory
(`~/Library/Application Support/mac-notes/` on macOS — Electron
userData follows the package.json `name`). No cloud sync, no
account. Nothing leaves the machine in the background except the
updater's quiet GitHub release check;
note content goes to your AI provider only when you press an AI
button, and the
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
flashcards.json                 ({cards: [{id, bcId, nbId, notebookTitle, front, back,
                                  srs: {ease, intervalDays, reps, lapses, dueAt, ...}}],
                                  settings: {remindersEnabled, quietStart, quietEnd}})
goals.json                      ({goals: [{id, title, target, progress, unit, color, x, y, achievedAt}]})
timetable.json                  ({blocks: [{id, title, day (0=Mon), start, end, color, reminderId}]})
study.json                      ({sets: [{id, title, source, cards, quiz}],
                                  attempts: [{id, title, correct, total, percent, autoSubmitted, review}]})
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
updater-token.json              (legacy, pre-public-repo; no longer used,
                                  still excluded from library backups)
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
  `macNotes.cards.*` (flashcard decks, grading, reminder settings) and
  `macNotes.share.*` (prepare/export/import `.macnotes`, reveal, copy).
  The renderer has no Node access.
- **Renderer (`renderer/`)** — `index.html` (layout + element IDs the app
  code binds to), `styles.css` (pink pastel + evening-dark themes, isometric room), and plain
  scripts loaded in order: `palettes.js` (33 bookcase palettes), `paper.js`
  (templates + decorative patterns), `draw.js` (all tools, undo/redo, zoom),
  `pdf.js` (PDF.js rendering + annotation), `storage.js` (renderer-side
  wrapper around `window.macNotes`), `ai.js` (AI panel + Settings AI
  section), `qr.js` (dependency-free QR encoder, byte mode / EC-M /
  versions 1–10), `study.js` (flashcard study + review queue),
  `share-story.js` (share dialog + 9:16 story export), `app.js` (wires sidebar, pages,
  toolbar and autosave together). PDF.js is loaded as an ES module from
  `node_modules/pdfjs-dist/build/pdf.min.mjs` and attached to
  `window.pdfjsLib` before `pdf.js` runs.

Storage layout (see Storage above): Library > Bookcase > Notebook > Page;
one folder per bookcase/notebook, `meta.json` (title, page order), one JSON
file per page under `pages/`, imported PDFs and images under `assets/`.
Calendar notes, whiteboard, reminders, pinboard, exams (`exams.json`) and
study sessions/prefs (`study.json`) are separate top-level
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
npm run build:win    # Windows x64 NSIS installer .exe in dist/
npm run build:release  # mac zip + win exe + manifest + delta (see Updating)
```

Both build commands first run `node tools/fetch-ytdlp.js`, which
downloads the pinned standalone macOS yt-dlp from the yt-dlp GitHub
releases, verifies its SHA-256, and places it in the gitignored
`build-resources/bin/yt-dlp` for electron-builder to bundle as
`Contents/Resources/bin/yt-dlp` (cached after the first fetch; the
binary is never committed). In a dev run, Focus music uses that
copy, then a system yt-dlp if present.
