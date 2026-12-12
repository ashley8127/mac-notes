/* MacNotes two-page spread math — pure helpers, no DOM.
 *
 * Pairing follows MS Word "Multiple pages" / an open book read left to
 * right: pages pair up as (1,2), (3,4), (5,6), … using 1-based page
 * numbers, i.e. 0-based indices (0,1), (2,3), … The last spread of an
 * odd-length notebook holds a single page (right slot is empty).
 *
 * Exposes window.SpreadView. (In Node, module.exports = SpreadView so
 * the QA harness can unit-test the pairing/navigation rules.)
 */
(function () {
  'use strict';

  function clampIdx(idx, count) {
    if (!count || count < 1) return 0;
    idx = Math.floor(Number(idx) || 0);
    return Math.max(0, Math.min(count - 1, idx));
  }

  /* 0-based index of the left page of the spread containing idx. */
  function spreadStart(idx, count) {
    var i = clampIdx(idx, count);
    return i - (i % 2);
  }

  /* [leftIdx, rightIdx|null] for the spread containing idx. */
  function spreadPages(idx, count) {
    if (!count || count < 1) return [0, null];
    var left = spreadStart(idx, count);
    return [left, left + 1 < count ? left + 1 : null];
  }

  /* Left index of the next spread, or null when already on the last. */
  function nextSpreadStart(idx, count) {
    if (!count || count < 1) return null;
    var next = spreadStart(idx, count) + 2;
    return next < count ? next : null;
  }

  /* Left index of the previous spread, or null on the first spread. */
  function prevSpreadStart(idx, count) {
    if (!count || count < 1) return null;
    var prev = spreadStart(idx, count) - 2;
    return prev >= 0 ? prev : null;
  }

  function spreadCount(count) {
    if (!count || count < 1) return 0;
    return Math.ceil(count / 2);
  }

  /* 0-based position of idx's spread among all spreads (for labels). */
  function spreadIndex(idx, count) {
    return spreadStart(idx, count) / 2;
  }

  var SpreadView = {
    clampIdx: clampIdx,
    spreadStart: spreadStart,
    spreadPages: spreadPages,
    nextSpreadStart: nextSpreadStart,
    prevSpreadStart: prevSpreadStart,
    spreadCount: spreadCount,
    spreadIndex: spreadIndex,
  };

  if (typeof window !== 'undefined') window.SpreadView = SpreadView;
  if (typeof module !== 'undefined' && module.exports) module.exports = SpreadView;
})();
