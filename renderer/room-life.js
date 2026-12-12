/* MacNotes — room life: seasonal decor choice + Mochi the cat.
 *
 * Pure state logic (no DOM) so it can be unit-tested in Node; app.js
 * owns persistence (localStorage 'macnotes-room-life-v1', same pattern
 * as the day/evening theme) and pixel-home.js owns the drawing.
 *
 * The cat: click her in the room to pet her (meow + happy animation,
 * happiness up). Studying earns treats — 1 treat per 10 study minutes
 * in a notebook/whiteboard, 1 per 5 distinct pages edited per day —
 * and feeding a treat restores fullness + happiness. Fullness and
 * happiness decay slowly in real time (also while the app is closed),
 * so she is glad to see you, but never punishing: both floor at 0 and
 * a pet always helps. The meow is synthesized locally with WebAudio
 * (no audio files, no network) and can be muted; the mute choice and
 * the seasonal theme are persisted in the same state object.
 */
(function () {
  'use strict';

  var SEASONS = [
    { id: 'default', label: 'Cozy default', icon: '🏠' },
    { id: 'tet', label: 'Tet', icon: '🌸' },
    { id: 'christmas', label: 'Christmas', icon: '🎄' },
    { id: 'halloween', label: 'Halloween', icon: '🎃' }
  ];
  var CAT_NAME = 'Mochi';
  var STUDY_MINUTES_PER_TREAT = 10;
  var PAGES_PER_TREAT = 5;
  // Decay per hour away / idle. A full cat gets peckish over ~2 days.
  var FULLNESS_DECAY_PER_HOUR = 2.2;
  var HAPPINESS_DECAY_PER_HOUR = 1.1;

  function isSeason(id) {
    return SEASONS.some(function (s) { return s.id === id; });
  }
  function clamp100(v) { return Math.max(0, Math.min(100, v)); }

  function defaultState(now) {
    return {
      season: 'default',
      muted: false,
      fullness: 72,       // 0 hungry .. 100 full
      happiness: 68,      // 0 grumpy .. 100 delighted
      treats: 2,          // welcome treats so feeding works on day one
      studyMinutes: 0,    // lifetime credited study minutes
      studyRemainder: 0,  // minutes banked toward the next treat
      pagesEdited: 0,     // lifetime credited distinct-page edits
      pageRemainder: 0,   // page credits banked toward the next treat
      creditedPages: [],  // "YYYY-MM-DD|pageKey", capped (anti-farming)
      pets: 0,
      feeds: 0,
      lastPetAt: 0,
      lastSeenAt: now || 0
    };
  }

  // Coerce anything read from storage into a sane state (never throws).
  function normalize(raw, now) {
    var st = defaultState(now);
    if (!raw || typeof raw !== 'object') return st;
    if (isSeason(raw.season)) st.season = raw.season;
    st.muted = !!raw.muted;
    ['fullness', 'happiness'].forEach(function (k) {
      if (isFinite(raw[k])) st[k] = clamp100(Number(raw[k]));
    });
    ['treats', 'studyMinutes', 'studyRemainder', 'pagesEdited',
     'pageRemainder', 'pets', 'feeds'].forEach(function (k) {
      if (isFinite(raw[k]) && raw[k] > 0) st[k] = Math.floor(Number(raw[k]));
    });
    if (Array.isArray(raw.creditedPages)) {
      st.creditedPages = raw.creditedPages
        .filter(function (x) { return typeof x === 'string'; }).slice(-240);
    }
    if (isFinite(raw.lastPetAt)) st.lastPetAt = Number(raw.lastPetAt);
    if (isFinite(raw.lastSeenAt) && raw.lastSeenAt > 0) {
      st.lastSeenAt = Number(raw.lastSeenAt);
    }
    return st;
  }

  // Apply real-time decay up to `now` (ms epoch). Mutates + returns st.
  function applyDecay(st, now) {
    if (!st.lastSeenAt) { st.lastSeenAt = now; return st; }
    var hours = Math.max(0, (now - st.lastSeenAt) / 3600000);
    if (hours > 0) {
      st.fullness = clamp100(st.fullness - hours * FULLNESS_DECAY_PER_HOUR);
      // A hungry cat also gets a little grumpier.
      var hungryExtra = st.fullness < 25 ? 0.9 : 0;
      st.happiness = clamp100(st.happiness -
        hours * (HAPPINESS_DECAY_PER_HOUR + hungryExtra));
    }
    st.lastSeenAt = now;
    return st;
  }

  function mood(st) {
    if (st.fullness < 25) return 'hungry';
    if (st.happiness >= 80) return 'delighted';
    if (st.happiness >= 45) return 'content';
    return 'sleepy';
  }

  // Petting always works; the happiness boost has a short cooldown so
  // click-spam cannot max her out in two seconds (meow/animation are
  // the caller's job and fire on every click regardless).
  function pet(st, now) {
    applyDecay(st, now);
    st.pets += 1;
    var boosted = now - st.lastPetAt >= 20000;
    if (boosted) {
      st.happiness = clamp100(st.happiness + 5);
      st.lastPetAt = now;
    }
    return { boosted: boosted, mood: mood(st) };
  }

  function feed(st, now) {
    applyDecay(st, now);
    if (st.treats <= 0) return { ok: false, reason: 'no-treats' };
    if (st.fullness >= 98) return { ok: false, reason: 'full' };
    st.treats -= 1;
    st.feeds += 1;
    st.fullness = clamp100(st.fullness + 38);
    st.happiness = clamp100(st.happiness + 14);
    return { ok: true, mood: mood(st) };
  }

  // Credit study time (whole minutes). Returns treats earned.
  function creditStudy(st, minutes, now) {
    minutes = Math.floor(Number(minutes) || 0);
    if (minutes <= 0) return 0;
    applyDecay(st, now);
    st.studyMinutes += minutes;
    st.studyRemainder += minutes;
    var earned = Math.floor(st.studyRemainder / STUDY_MINUTES_PER_TREAT);
    if (earned > 0) {
      st.treats += earned;
      st.studyRemainder -= earned * STUDY_MINUTES_PER_TREAT;
    }
    return earned;
  }

  // Credit editing a page. The same page only counts once per day, so
  // scribbling on one page cannot farm treats. Returns treats earned.
  function creditPage(st, pageKey, now, dayKey) {
    if (!pageKey) return 0;
    applyDecay(st, now);
    var tag = (dayKey || '') + '|' + pageKey;
    if (st.creditedPages.indexOf(tag) !== -1) return 0;
    st.creditedPages.push(tag);
    if (st.creditedPages.length > 240) {
      st.creditedPages = st.creditedPages.slice(-240);
    }
    st.pagesEdited += 1;
    st.pageRemainder += 1;
    var earned = Math.floor(st.pageRemainder / PAGES_PER_TREAT);
    if (earned > 0) {
      st.treats += earned;
      st.pageRemainder -= earned * PAGES_PER_TREAT;
    }
    return earned;
  }

  /* Synthesized meow: a little pitch-gliding "mrr-ow" — fundamental
     sweeps up then down with vibrato, through a bandpass that moves
     with it (formant-ish), short gain envelope. Local only; pass an
     AudioContext (app.js keeps one, created on first user gesture).
     Returns true when a meow was actually scheduled. */
  function playMeow(ctx, opts) {
    if (!ctx || typeof ctx.createOscillator !== 'function') return false;
    opts = opts || {};
    if (opts.muted) return false;
    try {
      var t0 = ctx.currentTime || 0;
      var dur = 0.55;
      var osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      var f = osc.frequency;
      var base = 520 + Math.random() * 90; // slight variety per meow
      f.setValueAtTime(base, t0);
      f.exponentialRampToValueAtTime(base * 1.55, t0 + 0.14);
      f.exponentialRampToValueAtTime(base * 1.28, t0 + 0.3);
      f.exponentialRampToValueAtTime(base * 0.72, t0 + dur);
      // Vibrato LFO into the frequency.
      var lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 26;
      var lfoGain = ctx.createGain();
      lfoGain.gain.value = 14;
      lfo.connect(lfoGain);
      lfoGain.connect(f);
      // Moving bandpass = the vowel-ish body of the meow.
      var filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 2.2;
      filter.frequency.setValueAtTime(900, t0);
      filter.frequency.exponentialRampToValueAtTime(1500, t0 + 0.16);
      filter.frequency.exponentialRampToValueAtTime(700, t0 + dur);
      var gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.16, t0 + 0.07);
      gain.gain.setValueAtTime(0.16, t0 + dur - 0.16);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(ctx.destination);
      osc.start(t0);
      lfo.start(t0);
      osc.stop(t0 + dur + 0.05);
      lfo.stop(t0 + dur + 0.05);
      return true;
    } catch (e) {
      return false;
    }
  }

  var api = {
    SEASONS: SEASONS,
    CAT_NAME: CAT_NAME,
    STUDY_MINUTES_PER_TREAT: STUDY_MINUTES_PER_TREAT,
    PAGES_PER_TREAT: PAGES_PER_TREAT,
    isSeason: isSeason,
    defaultState: defaultState,
    normalize: normalize,
    applyDecay: applyDecay,
    mood: mood,
    pet: pet,
    feed: feed,
    creditStudy: creditStudy,
    creditPage: creditPage,
    playMeow: playMeow
  };
  if (typeof window !== 'undefined') window.RoomLife = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
