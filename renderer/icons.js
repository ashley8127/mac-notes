/* MacNotes — hand-drawn icon set (owner 0.6.2: no stock/emoji icons,
   everything drawn by us in one consistent line style).
   24x24 grid, 1.8 stroke, round caps/joins, currentColor.
   Usage: <span data-icon="note"></span> in HTML (auto-filled), or
   MNIcon('note') -> svg string in JS. */
(function () {
  'use strict';
  var P = {
    note: '<path d="M10 19V7l9-2.2V16"/><path d="M10 10.5l9-2.2"/><circle cx="7" cy="19" r="3" fill="currentColor" stroke="none"/><circle cx="16" cy="16" r="3" fill="currentColor" stroke="none"/>',
    shuffle: '<path d="M3.5 6.5h3.2c4.6 0 5.7 11 10.3 11h3.5"/><path d="M17.8 14.8l2.9 2.7-2.9 2.7"/><path d="M3.5 17.5h3.2c1.9 0 3.2-1.9 4.4-4.2"/><path d="M13.4 10.7c1-2.3 2-4.2 3.6-4.2h3.5"/><path d="M17.8 3.8l2.9 2.7-2.9 2.7"/>',
    repeat: '<path d="M19.5 7.5H9a4.5 4.5 0 0 0-4.5 4.5v1"/><path d="M4.5 16.5H15a4.5 4.5 0 0 0 4.5-4.5v-1"/><path d="M16.2 3.6l4.1 3.9-4.1 3.9z" fill="currentColor" stroke="none"/><path d="M7.8 20.4l-4.1-3.9 4.1-3.9z" fill="currentColor" stroke="none"/>',
    repeat1: '<path d="M19.5 7.5H9a4.5 4.5 0 0 0-4.5 4.5v1"/><path d="M4.5 16.5H15a4.5 4.5 0 0 0 4.5-4.5v-1"/><path d="M16.2 3.6l4.1 3.9-4.1 3.9z" fill="currentColor" stroke="none"/><path d="M7.8 20.4l-4.1-3.9 4.1-3.9z" fill="currentColor" stroke="none"/><path d="M12 9.5v5"/>',
    volume: '<path d="M4 9.5v5h3.5L13 19V5L7.5 9.5H4z" fill="currentColor" stroke="none"/><path d="M15.8 9.2a4.2 4.2 0 0 1 0 5.6"/><path d="M18.4 6.8a7.6 7.6 0 0 1 0 10.4"/>',
    // Play triangle is optically centred: ink bbox 7.7..18.1
    // (centre 12.9, +0.9 right of grid centre — a right-pointing
    // triangle reads left-heavy, so a slight right shift looks
    // centred; the old 8.8..19.8 sat +2.3 right and visibly
    // jumped against the exactly-centred pause icon).
    // Audit: node tools/render-play-center-demo.js
    play: '<path d="M7.7 5.5v13L18.1 12z"/>',
    pause: '<rect x="7.2" y="6" width="3.4" height="12" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.4" y="6" width="3.4" height="12" rx="1.2" fill="currentColor" stroke="none"/>',
    prev: '<path d="M5.5 5v14"/><path d="M18.5 6l-9 6 9 6z"/>',
    next: '<path d="M18.5 5v14"/><path d="M5.5 6l9 6-9 6z"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
    disc: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="0.5" fill="currentColor"/>',
    calendar: '<rect x="4" y="6" width="16" height="14" rx="2"/><path d="M4 10.5h16M8.5 3.5v4M15.5 3.5v4"/><circle cx="8.5" cy="14.5" r="0.6" fill="currentColor"/><circle cx="12" cy="14.5" r="0.6" fill="currentColor"/><circle cx="15.5" cy="14.5" r="0.6" fill="currentColor"/>',
    bell: '<path d="M6 16v-5a6 6 0 0 1 12 0v5l1.5 3h-15z"/><path d="M10 21a2.2 2.2 0 0 0 4 0"/>',
    pin: '<path d="M14.5 4.5l5 5-3 .5-3.5 3.5.5 3-2 2-1-5.5L5 18.5l-.5-.5L10 12.5 4.5 11.5l2-2 3 .5L13 6.5z"/>',
    image: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="M4 17l5-4 3.5 3L16 13l4 3.5"/>',
    coffee: '<path d="M5 10h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z"/><path d="M16 11h2a3 3 0 0 1 0 6h-2"/><path d="M8.5 3.5c0 1.5-1.5 1.5-1.5 3M12.5 3.5c0 1.5-1.5 1.5-1.5 3"/>',
    chart: '<path d="M4 4v16h16"/><path d="M8 16v-5M12 16V8M16 16v-8"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1"/>',
    moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8"/>',
    book: '<path d="M6 3h13v18H6z"/><path d="M6 3v18"/><path d="M10 8h5"/>',
    spread: '<path d="M12 6c-2-1.6-5-2-8-2v14c3 0 6 .4 8 2 2-1.6 5-2 8-2V4c-3 0-6 .4-8 2z"/><path d="M12 6v14"/>',
    lock: '<rect x="6" y="11" width="12" height="9" rx="2"/><path d="M9 11V8a3 3 0 0 1 6 0v3"/><circle cx="12" cy="15.5" r="1.2"/>',
    unlock: '<rect x="6" y="11" width="12" height="9" rx="2"/><path d="M9 11V8a3 3 0 0 1 5.8-1"/><circle cx="12" cy="15.5" r="1.2"/>',
    sparkles: '<path d="M11 4l1.6 4.4L17 10l-4.4 1.6L11 16l-1.6-4.4L5 10l4.4-1.6z"/><path d="M18.5 14.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
    pen: '<path d="M5 19l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L9 18z"/><path d="M14.5 6.5l3 3"/>',
    pencil: '<path d="M4 20l1.5-4.5L16 5l3 3L8.5 18.5z"/><path d="M14 7l3 3"/>',
    ink: '<path d="M12 3l4 7-4 11L8 10z"/><circle cx="12" cy="11" r="1.4"/><path d="M12 12.5V18"/>',
    highlight: '<path d="M15.5 3.5l5 5L11 18H6v-5z"/><path d="M13.5 5.5l5 5"/><path d="M6 13l5 5"/><path d="M3.5 21h11"/>',
    eraser: '<path d="M7 20h13"/><path d="M5 15l8.5-8.5a2 2 0 0 1 2.8 0l3.2 3.2a2 2 0 0 1 0 2.8L13 19H8z"/><path d="M8.5 11.5l4 4"/>',
    ruler: '<rect x="3" y="9" width="18" height="6" rx="1" transform="rotate(-18 12 12)"/><path d="M8 10.2l.8 2M12 8.9l.8 2M16 7.6l.8 2"/>',
    search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l5 5"/>',
    history: '<path d="M4 12a8 8 0 1 1 2.3 5.6"/><path d="M4 20v-5h5"/><path d="M12 8v4.5l3 2"/>',
    note2: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 12h6M9 16h6"/>',
    paper: '<rect x="5" y="4" width="14" height="16" rx="2"/><path d="M5 9h14M9 4v16"/>',
    sakura: '<path d="M12 4c1.8 2 1.8 5 0 7-1.8-2-1.8-5 0-7z"/><path d="M19.5 9.5c-.6 2.7-2.8 4.4-5.5 4.2.9-2.6 3-4.1 5.5-4.2z"/><path d="M16.5 18.5c-2.6.4-5-.9-6-3.4 2.7-.2 5 1.1 6 3.4z"/><path d="M7.5 18.5c1-2.3 3.3-3.6 6-3.4-1 2.5-3.4 3.8-6 3.4z"/><path d="M4.5 9.5c2.5.1 4.6 1.6 5.5 4.2-2.7.2-4.9-1.5-5.5-4.2z"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13"/><path d="M10 11v5M14 11v5"/>',
    edit: '<path d="M5 19l1-4L16.5 4.5a2.1 2.1 0 0 1 3 3L9 18z"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    x: '<path d="M6 6l12 12M18 6L6 18"/>',
    cloud: '<path d="M7 18a4.5 4.5 0 0 1-.4-9A6 6 0 0 1 18.3 11 3.8 3.8 0 0 1 17.5 18z"/>',
    download: '<path d="M12 4v11M7 11l5 5 5-5"/><path d="M5 20h14"/>',
    upload: '<path d="M12 15V4M7 8l5-5 5 5"/><path d="M5 20h14"/>',
    grad: '<path d="M12 5L2.5 9.5 12 14l9.5-4.5z"/><path d="M6.5 11.5V16c0 1.7 2.5 3 5.5 3s5.5-1.3 5.5-3v-4.5"/><path d="M21.5 9.5V15"/>',
    palette: '<circle cx="12" cy="12" r="8.5"/><circle cx="8.5" cy="10" r="1.1" fill="currentColor"/><circle cx="12" cy="7.5" r="1.1" fill="currentColor"/><circle cx="15.5" cy="10" r="1.1" fill="currentColor"/><path d="M12 20.5c4.5 0 8.5-3.8 8.5-8.5"/>',
    hand: '<path d="M8 12V6a1.6 1.6 0 0 1 3.2 0v5V5a1.6 1.6 0 0 1 3.2 0v6V6a1.6 1.6 0 0 1 3.2 0v7c0 4-2.5 7-6.5 7S6 17.5 4.8 14L3.6 10.8c-.3-1 .8-1.8 1.7-1.2L8 11.5"/>',
    lasso: '<circle cx="12" cy="10" r="6.5" stroke-dasharray="3.5 3"/><path d="M16.5 15.5c1.5 2 1 4-1 5"/>',
    line: '<path d="M5 19L19 5"/>',
    rect: '<rect x="4" y="6" width="16" height="12" rx="1.5"/>',
    circle: '<circle cx="12" cy="12" r="8"/>',
    triangle: '<path d="M12 5l8 14H4z"/>',
    grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
    sidebar: '<rect x="4" y="5" width="16" height="14" rx="2"/><path d="M10 5v14"/>',
    present: '<rect x="3" y="5" width="18" height="12" rx="2"/><path d="M10.5 9l4.5 2.5-4.5 2.5z"/><path d="M9 21h6"/>',
    flame: '<path d="M12 3c1 3.5-3.5 5-3.5 9a3.5 3.5 0 0 0 7 0c0-1.5-.8-2.5-1.5-3.5.2 2.5 3.5 3.7 3.5 7a5.5 5.5 0 0 1-11 0C6.5 9.5 11 7.5 12 3z"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
    timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 10v3.5l2.5 1.5M9.5 3h5M12 3v3"/>',
    chat: '<path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9l-5 4z"/><path d="M8 9h8M8 12.5h5"/>',
    cards: '<rect x="5" y="7" width="13" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
    warn: '<path d="M12 4L2.8 20h18.4z"/><path d="M12 10v4.5"/><circle cx="12" cy="17.2" r="0.7" fill="currentColor"/>',
    list: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="5" cy="6" r="0.8" fill="currentColor"/><circle cx="5" cy="12" r="0.8" fill="currentColor"/><circle cx="5" cy="18" r="0.8" fill="currentColor"/>',
    refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 3v5h-5"/>',
    share: '<circle cx="6" cy="12" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8.2 10.8l7.6-3.6M8.2 13.2l7.6 3.6"/>',
    trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 5H4a3 3 0 0 0 3 4M17 5h3a3 3 0 0 1-3 4"/><path d="M12 14v3M8.5 20h7M10 17h4l.7 3H9.3z"/>',
    cat: '<path d="M5 10l-1-5 5 3M19 10l1-5-5 3"/><circle cx="12" cy="14" r="6.5"/><circle cx="9.5" cy="13.5" r="0.7" fill="currentColor"/><circle cx="14.5" cy="13.5" r="0.7" fill="currentColor"/><path d="M11 16.5h2M3 15l3 .8M21 15l-3 .8"/>',
    fish: '<path d="M3 12c3-4 7-6 11-6 3 0 5 2 7 6-2 4-4 6-7 6-4 0-8-2-11-6z"/><path d="M3 12l-1-4M3 12l-1 4"/><circle cx="16.5" cy="10.5" r="0.8" fill="currentColor"/>',
    arrow: '<path d="M4 12h15M14 6l6 6-6 6"/>',
    star: '<path d="M12 4l2.3 4.9 5.4.7-4 3.7 1 5.3L12 16l-4.7 2.6 1-5.3-4-3.7 5.4-.7z"/>',
    heart: '<path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 7.5 3c0 5.4-7.5 10-7.5 10z"/>',
    brush: '<path d="M17 3l4 4-8.5 8.5H8.5V11z"/><path d="M8.5 15.5C6 16 4.5 18 4 21c3-.5 5-2 5.5-4.5"/>',
    tree: '<path d="M12 3l5 7h-3l4 6H6l4-6H7z"/><path d="M12 16v5"/>',
    map: '<path d="M9 4L3 6v14l6-2 6 2 6-2V4l-6 2-6-2z"/><path d="M9 4v14M15 6v14"/>',
    compass: '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
    save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h8V4M8 20v-7h8v7"/>',
    home: '<path d="M4 11l8-7 8 7"/><path d="M6.5 9.5V20h11V9.5"/><path d="M10 20v-5h4v5"/>',
    link: '<path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 1 0-5.7-5.7L12 6.6"/><path d="M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 1 0 5.7 5.7L12 17.4"/>',
    phone: '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 18h2"/>',
    mute: '<path d="M4 9.5v5h3.5L13 19V5L7.5 9.5H4z" fill="currentColor" stroke="none"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
    mood1: '<circle cx="12" cy="12" r="8.5"/><path d="M8.5 10l2 1.5M15.5 10l-2 1.5"/><path d="M8.5 16.5c1.2-1.6 5.8-1.6 7 0"/>',
    mood2: '<circle cx="12" cy="12" r="8.5"/><circle cx="9" cy="10" r="0.8" fill="currentColor"/><circle cx="15" cy="10" r="0.8" fill="currentColor"/><path d="M8.5 16c1.2-1.4 5.8-1.4 7 0"/>',
    mood3: '<circle cx="12" cy="12" r="8.5"/><circle cx="9" cy="10" r="0.8" fill="currentColor"/><circle cx="15" cy="10" r="0.8" fill="currentColor"/><path d="M9 15.5h6"/>',
    mood4: '<circle cx="12" cy="12" r="8.5"/><circle cx="9" cy="10" r="0.8" fill="currentColor"/><circle cx="15" cy="10" r="0.8" fill="currentColor"/><path d="M8.5 14.5c1.2 1.6 5.8 1.6 7 0"/>',
    mood5: '<circle cx="12" cy="12" r="8.5"/><path d="M7.5 10c.8-1 2.2-1 3 0M13.5 10c.8-1 2.2-1 3 0"/><path d="M8 14c1.4 2.2 6.6 2.2 8 0"/>',
    sprout: '<path d="M12 21v-8"/><path d="M12 13c0-3.5-2.5-5.5-6-5.5 0 3.5 2.5 5.5 6 5.5z"/><path d="M12 11c0-3 2-5 5.5-5 0 3.2-2.2 5-5.5 5z"/>',
    lantern: '<path d="M9 3h6M12 3v2"/><ellipse cx="12" cy="12" rx="6" ry="7"/><path d="M12 5v14M6.5 8.5h11M6.5 15.5h11M12 19v2"/>',
    back: '<path d="M19 12H5M10 6l-6 6 6 6"/>'
  };
  function svg(name) {
    var body = P[name] || P.sparkles;
    return '<svg class="mn-ic-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
      'stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + '</svg>';
  }
  window.MNIcon = svg;
  window.MNIconNames = Object.keys(P);
  function fill(root) {
    (root || document).querySelectorAll('[data-icon]').forEach(function (n) {
      if (!n.dataset.iconDone) { n.innerHTML = svg(n.dataset.icon); n.dataset.iconDone = '1'; }
    });
  }
  window.MNIconFill = fill;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { fill(); });
  else fill();
})();
