/* MacNotes — room life: seasonal decor choice for the pixel room.
 *
 * Pure state logic (no DOM) so it can be unit-tested in Node; app.js
 * owns persistence (localStorage 'macnotes-room-life-v1', same pattern
 * as the day/evening theme) and pixel-home.js owns the drawing.
 *
 * The cat on the sofa is decoration only — the old pet/feed/treats
 * care mode was removed (owner), so this module now only carries
 * the manual season picker. Old stored cat fields are ignored and
 * dropped on the next save.
 */
(function () {
  'use strict';

  var SEASONS = [
 { id:'default', label:'Cozy default', icon:''},
 { id:'tet', label:'Tet', icon:''},
 { id:'christmas', label:'Christmas', icon:''},
 { id:'halloween', label:'Halloween', icon:''}
  ];

  function isSeason(id) {
    return SEASONS.some(function (s) { return s.id === id; });
  }

  function defaultState() {
    return { season: 'default' };
  }

  // Coerce anything read from storage into a sane state (never throws).
  function normalize(raw) {
    var st = defaultState();
    if (raw && typeof raw === 'object' && isSeason(raw.season)) {
      st.season = raw.season;
    }
    return st;
  }

  var api = {
    SEASONS: SEASONS,
    isSeason: isSeason,
    defaultState: defaultState,
    normalize: normalize
  };
  if (typeof window !== 'undefined') window.RoomLife = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
