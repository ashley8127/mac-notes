/* MacNotes share-notebook + story export (renderer).
   Share: MacNotes is local-first, so there is no hosted link. Sharing
   produces one .macnotes file (notebook + assets + its flashcard deck)
   to send any way the owner likes, plus a QR code encoding the import
   info (title, pages, file name, checksum) so a scan says exactly what
   the file is. Import creates a new notebook — never overwrites.
   Story: the current page framed as a pretty 1080x1920 (9:16) PNG
   with decoration, caption and a profile footer. */
(function () {
  'use strict';
  var deps = null;
  var el = null;

  function bridge() {
    if (!window.macNotes || !window.macNotes.share) {
      throw new Error('Sharing needs a newer version of MacNotes (share bridge missing).');
    }
    return window.macNotes.share;
  }
  async function call(method) {
    var args = Array.prototype.slice.call(arguments, 1);
    var res = await bridge()[method].apply(null, args);
    if (res && typeof res === 'object' && res.error) throw new Error(res.error);
    return res;
  }
  function fmtBytes(n) {
    if (!Number.isFinite(n)) return '';
    if (n < 1024) return n + ' B';
    if (n < 1024 * 1024) return Math.round(n / 1024) + ' KB';
    return (n / (1024 * 1024)).toFixed(1) + ' MB';
  }

  /* ---------------- share dialog ---------------- */
  async function openShare() {
    var ctx = deps.getContext();
    if (!ctx) { deps.toast('Open a notebook first, then tap Share'); return; }
    var modal = deps.openModal('🔗 Share “' + ctx.title + '”',
      'MacNotes keeps everything on your Mac, so sharing is a file, not a link: ' +
      'save the .macnotes file and send it however you like (AirDrop, Messenger, email). ' +
      'The QR code carries the import info for the file.', true);
    var body = modal.body;
    body.appendChild(el('p', 'muted', 'Packing your notebook…'));
    var close = el('button', 'pill-btn', 'Close');
    close.onclick = deps.closeModal;
    modal.actions.appendChild(close);
    try {
      var info = await call('prepare', ctx.bcId, ctx.nbId);
      renderShare(modal, ctx, info);
    } catch (err) {
      body.innerHTML = '';
      body.appendChild(el('p', 'muted', '⚠️ ' + err.message));
    }
  }

  function renderShare(modal, ctx, info) {
    var body = modal.body;
    body.innerHTML = '';
    var wrap = el('div', 'share-wrap');

    var qrBox = el('div', 'share-qr');
    var qrCanvas = el('canvas', 'share-qr-canvas');
    qrCanvas.width = 440; qrCanvas.height = 440;
    qrCanvas.setAttribute('role', 'img');
    qrCanvas.setAttribute('aria-label', 'QR code with import info for ' + info.title);
    try {
      window.MacNotesQR.drawToCanvas(qrCanvas.getContext('2d'), info.importInfo, 440);
    } catch (err) {
      qrBox.appendChild(el('p', 'muted small', 'QR unavailable: ' + err.message));
    }
    qrBox.appendChild(qrCanvas);
    qrBox.appendChild(el('p', 'muted small share-qr-caption',
      'Scan to see what the file contains. The notebook itself travels as the file below.'));
    wrap.appendChild(qrBox);

    var side = el('div', 'share-side');
    side.appendChild(el('h4', 'ai-heading', info.title));
    var facts = el('ul', 'share-facts');
    [
      info.pageCount + (info.pageCount === 1 ? ' page' : ' pages'),
      info.cardCount > 0 ? info.cardCount + ' flashcards included' : 'no flashcards in this deck',
      'file: ' + info.fileName + (info.bytes ? ' · ' + fmtBytes(info.bytes) : ''),
    ].forEach(function (fact) { facts.appendChild(el('li', null, fact)); });
    side.appendChild(facts);
    side.appendChild(el('p', 'muted small',
      'Whoever receives it opens MacNotes → Share → Import and picks the file. ' +
      'It arrives as a new notebook; nothing of theirs is overwritten.'));

    var savedPath = null;
    var row = el('div', 'row-gap ai-actions');
    var saveBtn = el('button', 'pill-btn solid', '⬇ Save .macnotes file');
    var revealBtn = el('button', 'pill-btn', 'Show in Finder');
    revealBtn.disabled = true;
    var copyBtn = el('button', 'pill-btn', '📋 Copy import info');
    saveBtn.onclick = async function () {
      try {
        var res = await call('exportNotebook', ctx.bcId, ctx.nbId);
        if (res.canceled) { deps.toast('Share canceled'); return; }
        savedPath = res.filePath;
        revealBtn.disabled = false;
        deps.toast('Saved ' + info.fileName + ' — send it to your friend 💌');
      } catch (err) { deps.toast(err.message); }
    };
    revealBtn.onclick = async function () {
      if (!savedPath) return;
      try { await call('reveal', savedPath); } catch (err) { deps.toast(err.message); }
    };
    copyBtn.onclick = async function () {
      try {
        await call('copyText', info.importInfo);
        deps.toast('Import info copied 📋');
      } catch (err) { deps.toast(err.message); }
    };
    row.append(saveBtn, revealBtn, copyBtn);
    side.appendChild(row);

    var importRow = el('div', 'row-gap ai-actions share-import-row');
    var importBtn = el('button', 'pill-btn', '📥 Import a shared notebook…');
    importBtn.onclick = function () { importFlow(null); };
    importRow.appendChild(importBtn);
    side.appendChild(importRow);
    wrap.appendChild(side);
    body.appendChild(wrap);
  }

  /* Import: pick a destination bookcase (or use the given one), then
     the main process shows the file picker and imports. */
  async function importFlow(bookcase) {
    try {
      var bookcases = bookcase ? [bookcase] : await deps.listBookcases();
      if (!bookcases.length) { deps.toast('Create a bookcase first, then import into it'); return; }
      var modal = deps.openModal('📥 Import shared notebook',
        'Pick the shelf it should land on. It always arrives as a new notebook.');
      var select = el('select', 'share-import-select');
      bookcases.forEach(function (bc) {
        var opt = el('option', null, bc.title);
        opt.value = bc.id;
        select.appendChild(opt);
      });
      modal.body.appendChild(deps.field('Bookcase', select));
      var cancel = el('button', 'pill-btn', 'Cancel');
      cancel.onclick = deps.closeModal;
      var go = el('button', 'pill-btn solid', 'Choose .macnotes file…');
      go.onclick = async function () {
        try {
          var res = await call('importNotebook', select.value);
          if (res.canceled) { deps.toast('Import canceled'); return; }
          deps.closeModal();
          await deps.refreshLibrary();
          if (window.MacNotesStudy) window.MacNotesStudy.refreshBadge();
          deps.toast('Imported “' + res.title + '” (' + res.pageCount + ' pages' +
            (res.cardCount ? ', ' + res.cardCount + ' flashcards' : '') + ') 🌸');
        } catch (err) { deps.toast(err.message); }
      };
      modal.actions.append(cancel, go);
    } catch (err) { deps.toast(err.message); }
  }

  function renderSettingsSection(container) {
    var row = el('div', 'settings-row');
    var text = el('div', 'grow');
    text.appendChild(el('b', null, 'Shared notebooks'));
    text.appendChild(el('div', 'muted small',
      'Import a .macnotes file someone sent you. To share one of yours, open it and tap Share.'));
    var btn = el('button', 'pill-btn', '📥 Import…');
    btn.onclick = function () { importFlow(null); };
    row.append(text, btn);
    container.appendChild(row);
  }

  /* ---------------- story export (9:16) ---------------- */
  var STORY_W = 1080, STORY_H = 1920;
  var THEMES = [
    { id: 'pink', name: 'Blossom pink', from: '#FDE7F0', to: '#F6C6DA', ink: '#7A3350', accent: '#C65D7B', deco: '#EFA8BE' },
    { id: 'lavender', name: 'Lavender', from: '#ECE7FB', to: '#CFC2F2', ink: '#46356E', accent: '#7E5FA8', deco: '#B7A6E3' },
    { id: 'mint', name: 'Mint', from: '#E4F6EE', to: '#B9E7D2', ink: '#245C47', accent: '#2F9E7A', deco: '#8FD8BC' },
    { id: 'cream', name: 'Cream', from: '#FFF6E3', to: '#F7DFB2', ink: '#6E5124', accent: '#C98F3D', deco: '#EFC98A' },
    { id: 'navy', name: 'Evening navy', from: '#2B2A4E', to: '#17142B', ink: '#F3E6EE', accent: '#EFA8BE', deco: '#4A4478' },
  ];

  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  /* Deterministic sparkles so re-renders look identical. */
  function seeded(seed) {
    var s = seed || 1234567;
    return function () { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  }
  function fitFont(ctx, text, maxWidth, startPx, fontFn) {
    var px = startPx;
    while (px > 24) {
      ctx.font = fontFn(px);
      if (ctx.measureText(text).width <= maxWidth) break;
      px -= 4;
    }
    return px;
  }

  /* Draw the story onto ctx at STORY_W x STORY_H. pageCanvas is the
     composited A4 page. opts: {theme, title, caption, profile, dateLabel} */
  function drawStory(ctx, pageCanvas, opts) {
    opts = opts || {};
    var theme = THEMES.find(function (t) { return t.id === opts.theme; }) || THEMES[0];
    var W = STORY_W, H = STORY_H;
    var grad = ctx.createLinearGradient(0, 0, W * 0.3, H);
    grad.addColorStop(0, theme.from);
    grad.addColorStop(1, theme.to);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // soft deco circles + sparkles
    var rand = seeded(987654);
    ctx.save();
    for (var i = 0; i < 26; i++) {
      var cx = rand() * W, cy = rand() * H, r = 14 + rand() * 90;
      ctx.globalAlpha = 0.10 + rand() * 0.14;
      ctx.fillStyle = theme.deco;
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 0.85;
    ctx.fillStyle = theme.accent;
    ctx.font = '44px sans-serif';
    ctx.textAlign = 'center';
    ['✦', '✿', '♡', '✦', '✿', '♡'].forEach(function (glyph, gi) {
      var gx = [90, W - 100, 130, W - 140, 80, W - 90][gi];
      var gy = [150, 210, 900, 980, 1620, 1560][gi];
      ctx.fillText(glyph, gx, gy);
    });
    ctx.restore();

    // title
    ctx.fillStyle = theme.ink;
    ctx.textAlign = 'center';
    var title = String(opts.title || 'My notebook');
    fitFont(ctx, title, W - 180, 84, function (px) {
      return '700 ' + px + 'px "Playfair Display", Georgia, serif';
    });
    ctx.fillText(title, W / 2, 168);
    if (opts.caption) {
      ctx.fillStyle = theme.accent;
      var caption = String(opts.caption).slice(0, 90);
      fitFont(ctx, caption, W - 220, 44, function (px) {
        return 'italic 500 ' + px + 'px "Playfair Display", Georgia, serif';
      });
      ctx.fillText(caption, W / 2, 238);
    }

    // paper card with washi tape
    var cardX = 90, cardY = 300, cardW = W - 180;
    var cardH = Math.round(cardW * 1123 / 794) + 56; // page + frame padding
    ctx.save();
    ctx.shadowColor = 'rgba(60,30,50,0.30)';
    ctx.shadowBlur = 48;
    ctx.shadowOffsetY = 18;
    ctx.fillStyle = '#FFFDFB';
    roundRect(ctx, cardX, cardY, cardW, cardH, 36);
    ctx.fill();
    ctx.restore();
    if (pageCanvas) {
      ctx.save();
      roundRect(ctx, cardX + 28, cardY + 28, cardW - 56, cardH - 56, 22);
      ctx.clip();
      ctx.drawImage(pageCanvas, cardX + 28, cardY + 28, cardW - 56, cardH - 56);
      ctx.restore();
    }
    // washi strips
    ctx.save();
    ctx.globalAlpha = 0.75;
    ctx.fillStyle = theme.deco;
    [[cardX + 40, cardY - 18, -0.10], [cardX + cardW - 260, cardY - 18, 0.08]].forEach(function (tape) {
      ctx.save();
      ctx.translate(tape[0] + 110, tape[1] + 26);
      ctx.rotate(tape[2]);
      ctx.fillRect(-110, -26, 220, 52);
      ctx.restore();
    });
    ctx.restore();

    // profile footer pill
    var footerY = cardY + cardH + 56;
    var profile = String(opts.profile || '').trim();
    var footerText = '🌸 MacNotes' + (profile ? '  ·  ' + profile : '') +
      (opts.dateLabel ? '  ·  ' + opts.dateLabel : '');
    ctx.font = '600 40px -apple-system, "Segoe UI", sans-serif';
    var pillW = Math.min(W - 160, ctx.measureText(footerText).width + 90);
    ctx.save();
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = theme.id === 'navy' ? 'rgba(42,46,74,0.95)' : 'rgba(255,249,251,0.95)';
    roundRect(ctx, (W - pillW) / 2, footerY, pillW, 84, 42);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = theme.ink;
    ctx.textBaseline = 'middle';
    fitFont(ctx, footerText, pillW - 60, 40, function (px) {
      return '600 ' + px + 'px -apple-system, "Segoe UI", sans-serif';
    });
    ctx.fillText(footerText, W / 2, footerY + 44);
    ctx.textBaseline = 'alphabetic';
    return { width: W, height: H, theme: theme.id };
  }

  async function openStory() {
    var ctx = deps.getContext();
    if (!ctx) { deps.toast('Open a notebook page first, then tap Story'); return; }
    var modal = deps.openModal('📱 Story image',
      'Your page as a pretty 9:16 story (1080 × 1920). Pick a theme, add a caption, save the PNG.', true);
    var body = modal.body;
    body.appendChild(el('p', 'muted', 'Preparing your page…'));
    var close = el('button', 'pill-btn', 'Close');
    close.onclick = deps.closeModal;
    modal.actions.appendChild(close);
    var pageCanvas;
    try {
      pageCanvas = await deps.compositeStoryPage();
    } catch (err) {
      body.innerHTML = '';
      body.appendChild(el('p', 'muted', '⚠️ ' + err.message));
      return;
    }
    body.innerHTML = '';
    var wrap = el('div', 'share-wrap story-wrap');
    var preview = el('canvas', 'story-preview');
    preview.width = STORY_W; preview.height = STORY_H;
    preview.setAttribute('role', 'img');
    preview.setAttribute('aria-label', 'Story preview');
    wrap.appendChild(preview);

    var side = el('div', 'share-side');
    var themeId = 'pink';
    try { themeId = localStorage.getItem('macnotes-story-theme') || 'pink'; } catch (e) { /* noop */ }
    var themeRow = el('div', 'row-gap ai-actions');
    THEMES.forEach(function (theme) {
      var btn = el('button', 'choice story-theme' + (theme.id === themeId ? ' selected' : ''), theme.name);
      btn.style.background = 'linear-gradient(135deg,' + theme.from + ',' + theme.to + ')';
      btn.style.color = theme.ink;
      btn.onclick = function () {
        themeId = theme.id;
        try { localStorage.setItem('macnotes-story-theme', themeId); } catch (e) { /* noop */ }
        themeRow.querySelectorAll('.story-theme').forEach(function (b) { b.classList.remove('selected'); });
        btn.classList.add('selected');
        paint();
      };
      themeRow.appendChild(btn);
    });
    side.appendChild(deps.field('Theme', themeRow));

    var caption = el('input'); caption.type = 'text'; caption.maxLength = 90;
    caption.placeholder = 'Caption (optional) — e.g. today’s study notes ♡';
    side.appendChild(deps.field('Caption', caption));
    var profile = el('input'); profile.type = 'text'; profile.maxLength = 40;
    profile.placeholder = 'Your name for the footer (optional)';
    try { profile.value = localStorage.getItem('macnotes-profile-name') || ''; } catch (e) { /* noop */ }
    side.appendChild(deps.field('Profile footer', profile));

    var dateLabel = new Date().toLocaleDateString('en-GB',
      { day: 'numeric', month: 'short', year: 'numeric' });
    function paint() {
      drawStory(preview.getContext('2d'), pageCanvas, {
        theme: themeId, title: ctx.title, caption: caption.value,
        profile: profile.value, dateLabel: dateLabel,
      });
    }
    caption.addEventListener('input', paint);
    profile.addEventListener('input', function () {
      try { localStorage.setItem('macnotes-profile-name', profile.value); } catch (e) { /* noop */ }
      paint();
    });
    paint();

    var row = el('div', 'row-gap ai-actions');
    var saveBtn = el('button', 'pill-btn solid', '⬇ Save story PNG');
    saveBtn.onclick = async function () {
      try {
        var name = (ctx.title + '-story.png').replace(/[\\/:*?"<>|]/g, '_');
        var res = await window.macNotes.export.savePng(preview.toDataURL('image/png'), name);
        if (res && res.error) throw new Error(res.error);
        deps.toast(res && res.canceled ? 'Story export canceled' : 'Story saved 📱 1080 × 1920');
      } catch (err) { deps.toast(err.message); }
    };
    row.appendChild(saveBtn);
    side.appendChild(row);
    side.appendChild(el('p', 'muted small',
      'Made for Instagram / TikTok stories — the paper stays readable inside the frame.'));
    wrap.appendChild(side);
    body.appendChild(wrap);
  }

  function init(injected) {
    deps = injected;
    el = deps.el;
    var shareBtn = document.getElementById('btn-share');
    if (shareBtn) shareBtn.onclick = openShare;
    var storyBtn = document.getElementById('btn-story');
    if (storyBtn) storyBtn.onclick = openStory;
  }

  window.MacNotesShare = {
    init: init,
    openShare: openShare,
    importFlow: importFlow,
    openStory: openStory,
    renderSettingsSection: renderSettingsSection,
    _internals: { drawStory: drawStory, THEMES: THEMES, STORY_W: STORY_W, STORY_H: STORY_H },
  };
})();
