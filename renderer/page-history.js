/* CozyInk — unified per-page undo/redo (1.5, Issue 2).
 *
 * One snapshot history per page covering EVERYTHING on the page:
 * ink strokes (pen/pencil/ink/highlighter/eraser/line/shapes/lasso
 * move+delete+duplicate), text boxes, code boxes, images and
 * stickers/washi — create, edit, move, resize, rotate, recolour and
 * delete alike. app.js captures a snapshot after every mutation and
 * restores snapshots verbatim on undo/redo, so no object type can
 * drift out of history the way overlay objects used to (the old
 * DrawEngine history only ever saw strokes).
 *
 * Pure helpers only (no DOM), so the QA harness can require() this
 * file in Node. Snapshot shape:
 *   { strokes:[], texts:[], codeBoxes:[], images:[], stickers:[] }
 * Every field is plain JSON already (that is how pages persist).
 *
 * Large embedded strings (image `dataUrl`, custom-sticker
 * `content`) are interned: a PageHistory stores each distinct
 * string once in a per-history side store and keeps only a small
 * token ({__cozyinkInternedString: id}) in each stack snapshot.
 * Deep-cloning a multi-MB dataUrl into all 60 snapshots (and
 * JSON-stringifying it for every comparison) cost hundreds of MB
 * of heap and ~100ms per coalesced typing keystroke; tokenized
 * snapshots compare in microseconds and the side store holds one
 * copy per distinct string, pruned when no snapshot references it.
 * snapshotPage itself is a structural clone that shares immutable
 * strings instead of copying them, current()/undo()/redo() and
 * applySnapshot restore tokens back to the real strings, and
 * exportState emits the tokenized stack plus the side store
 * (`blobs`) so an exported history is small too. importState
 * accepts that format and the old plain-stack format alike.
 *
 * A push may carry opts.meta (plain JSON): a tag stored beside the
 * snapshot. Cross-page object moves (1.7 Issue 6) push the same
 * transaction meta into BOTH pages' histories, so app.js can undo
 * or redo the pair as one step from either page. currentMeta() /
 * nextMeta() expose the tags around the cursor; setCurrentMeta()
 * retags the current entry (a cut becomes a cut+paste transaction
 * once the paste lands). Metas ride along in export/import.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.PageHistory = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const FIELDS = ['strokes', 'texts', 'codeBoxes', 'images', 'stickers'];
  const DEFAULT_CAP = 60;
  const DEFAULT_COALESCE_MS = 900;
  /* Strings longer than this under a dataUrl/content key are
     interned instead of copied into every snapshot. */
  const INTERN_THRESHOLD = 8192;
  const TOKEN_KEY = '__cozyinkInternedString';
  const INTERNED_KEYS = { dataUrl: true, content: true };

  function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  function isToken(value, key) {
    return !!INTERNED_KEYS[key] && !!value &&
      typeof value === 'object' && !Array.isArray(value) &&
      Object.keys(value).length === 1 &&
      typeof value[TOKEN_KEY] === 'string';
  }

  let storeSeq = 0;
  /* Side store for one history: one copy per distinct large
     string, reference-counted by the snapshots in the stack so a
     blob is dropped as soon as cap/coalesce/truncate/reset leaves
     it unreferenced. Token ids carry the store uid, so a token
     from another history can never silently resolve to the wrong
     string here. */
  class InternStore {
    constructor() {
      this.uid = 's' + (++storeSeq);
      this.byValue = new Map(); // string -> id
      this.byId = new Map();    // id -> string
      this.refs = new Map();    // id -> snapshot reference count
      this.seq = 0;
    }
    intern(value) {
      let id = this.byValue.get(value);
      if (id === undefined) {
        id = this.uid + ':' + (++this.seq);
        this.byValue.set(value, id);
        this.byId.set(id, value);
      }
      return id;
    }
    retain(id) { this.refs.set(id, (this.refs.get(id) || 0) + 1); }
    release(id) {
      const n = (this.refs.get(id) || 0) - 1;
      if (n > 0) this.refs.set(id, n); else this.refs.delete(id);
    }
    /* Drop blobs no stack snapshot references (discarded push
       candidates, replaced/coalesced snapshots, …). */
    prune() {
      this.byId.forEach((value, id) => {
        if (!this.refs.has(id)) {
          this.byId.delete(id);
          this.byValue.delete(value);
        }
      });
    }
  }

  /* Structural transform of a plain-JSON value. Modes:
       clone      deep clone; strings are shared (immutable), so a
                  multi-MB dataUrl costs a reference, not a copy.
       tokenize   clone + replace large dataUrl/content strings
                  with tokens interned in opts.store; token ids
                  seen are pushed to opts.collect when given.
       import     like tokenize, but tokens in the input resolve
                  through opts.blobs and are re-interned (deduped
                  by value) into opts.store.
       detokenize clone + restore tokens from opts.store and/or
                  opts.blobs; an unresolvable token throws rather
                  than leaking a token object onto the page.
     JSON semantics are preserved: undefined/function/symbol object
     values drop out, array holes become null, NaN/Infinity become
     null, and cycles throw. */
  function transform(value, key, mode, opts, ancestors) {
    if (typeof value === 'string') {
      if ((mode === 'tokenize' || mode === 'import') &&
          INTERNED_KEYS[key] && value.length > INTERN_THRESHOLD) {
        const id = opts.store.intern(value);
        if (opts.collect) opts.collect.push(id);
        const token = {};
        token[TOKEN_KEY] = id;
        return token;
      }
      return value;
    }
    if (value === null || typeof value !== 'object') {
      if (typeof value === 'number' && !Number.isFinite(value)) return null;
      return value;
    }
    if (isToken(value, key)) {
      const id = value[TOKEN_KEY];
      if (mode === 'detokenize') {
        if (opts.store && opts.store.byId.has(id)) {
          return opts.store.byId.get(id);
        }
        if (opts.blobs && typeof opts.blobs[id] === 'string') {
          return opts.blobs[id];
        }
        throw new TypeError('page-history: interned string ' + id +
          ' cannot be restored without its side store (blobs)');
      }
      if (mode === 'import') {
        const restored = opts.blobs ? opts.blobs[id] : undefined;
        if (typeof restored !== 'string') {
          throw new TypeError('page-history: interned string ' + id +
            ' is missing from the imported blobs');
        }
        return transform(restored, key, mode, opts, ancestors);
      }
      if (mode === 'tokenize' && !opts.allowForeignTokens &&
          !(opts.store && opts.store.byId.has(id))) {
        throw new TypeError('page-history: tokenized snapshot from ' +
          'another history cannot be pushed; pass a plain snapshot');
      }
      if (opts.collect) opts.collect.push(id);
      const token = {};
      token[TOKEN_KEY] = id;
      return token;
    }
    if (ancestors.has(value)) {
      throw new TypeError('page-history: circular snapshot value');
    }
    ancestors.add(value);
    let out;
    if (Array.isArray(value)) {
      out = new Array(value.length);
      for (let i = 0; i < value.length; i++) {
        const item = value[i];
        out[i] = (item === undefined || typeof item === 'function' ||
          typeof item === 'symbol')
          ? null : transform(item, null, mode, opts, ancestors);
      }
    } else {
      out = {};
      Object.keys(value).forEach((k) => {
        const item = value[k];
        if (item === undefined || typeof item === 'function' ||
            typeof item === 'symbol') return;
        const transformed = transform(item, k, mode, opts, ancestors);
        if (k === '__proto__') {
          Object.defineProperty(out, k, { value: transformed,
            enumerable: true, writable: true, configurable: true });
        } else out[k] = transformed;
      });
    }
    ancestors.delete(value);
    return out;
  }

  /* Transform the undoable fields of a page/snapshot. Missing or
     non-array fields normalise to []. */
  function transformSnapshot(src, mode, opts) {
    const page = src || {};
    const snap = {};
    FIELDS.forEach((field) => {
      const value = field === 'strokes' && opts &&
          opts.strokesOverride !== undefined
        ? opts.strokesOverride : page[field];
      snap[field] = transform(Array.isArray(value) ? value : [],
        null, mode, opts || {}, new Set());
    });
    return snap;
  }

  /* Snapshot the undoable fields of a page. strokesOverride lets the
     host pass the DrawEngine's live strokes (page.strokes is only
     synced back on save/unmount, so it can lag one stroke behind).
     The result is a plain snapshot: objects are cloned, strings
     (including multi-MB dataUrls) are shared by reference. */
  function snapshotPage(page, strokesOverride) {
    return transformSnapshot(page, 'clone', { strokesOverride });
  }

  /* Write a snapshot back onto a page (fresh clones, so later edits
     never mutate the stored snapshot). Plain snapshots restore
     directly; a tokenized snapshot (e.g. one entry of an exported
     stack) restores when its side store is passed as `blobs`.
     Returns the page. */
  function applySnapshot(page, snap, blobs) {
    const clean = transformSnapshot(snap, 'detokenize', { blobs });
    FIELDS.forEach((field) => { page[field] = clean[field]; });
    return page;
  }

  /* Compare two plain snapshots via their tokenized forms, so a
     multi-MB dataUrl is interned (one Map lookup) instead of being
     JSON-stringified on both sides. The throwaway store dedupes
     equal strings to the same token and is discarded after. */
  function snapshotsEqual(a, b) {
    const store = new InternStore();
    const opts = { store, allowForeignTokens: true };
    return JSON.stringify(transformSnapshot(a, 'tokenize', opts)) ===
      JSON.stringify(transformSnapshot(b, 'tokenize', opts));
  }

  /* Cmd+Z / Ctrl+Z = undo, Cmd+Shift+Z / Ctrl+Shift+Z / Ctrl+Y =
     redo (Ctrl is the Windows spelling). Anything else (Alt combos,
     plain Z, Cmd+Shift+Y…) is not ours. */
  function undoActionForKey(e) {
    if (!e || e.altKey || !(e.metaKey || e.ctrlKey)) return null;
    const key = String(e.key || '').toLowerCase();
    if (key === 'z') return e.shiftKey ? 'redo' : 'undo';
    if (key === 'y' && e.ctrlKey && !e.metaKey && !e.shiftKey) return 'redo';
    return null;
  }

  /* Token ids referenced by a stored (tokenized) snapshot. */
  function collectTokenIds(value, key, out) {
    if (!value || typeof value !== 'object') return;
    if (isToken(value, key)) { out.push(value[TOKEN_KEY]); return; }
    if (Array.isArray(value)) {
      value.forEach((item) => collectTokenIds(item, null, out));
    } else {
      Object.keys(value).forEach((k) =>
        collectTokenIds(value[k], k, out));
    }
  }

  class PageHistory {
    constructor(initial, cap) {
      this.cap = Math.max(2, cap || DEFAULT_CAP);
      this._store = new InternStore();
      this.stack = [];
      this._keys = []; // JSON of each tokenized stack entry
      this._metas = []; // optional per-entry tag (opts.meta on push)
      this.index = 0;
      this._coalesceKey = null;
      this._coalesceAt = 0;
      const entry = this._tokenize(initial);
      this.stack.push(entry.snap);
      this._keys.push(entry.key);
      this._metas.push(null);
      this._retain(entry.ids);
      this._store.prune();
    }

    get size() { return this.stack.length; }
    canUndo() { return this.index > 0; }
    canRedo() { return this.index < this.stack.length - 1; }
    /* The current snapshot with interned strings restored. */
    current() {
      return transformSnapshot(this.stack[this.index], 'detokenize',
        { store: this._store });
    }
    /* Tag of the entry the cursor sits on (the step undo would
       take back), and of the next entry (the step redo would
       re-apply). Null when untagged / at the ends. */
    currentMeta() { return clone(this._metas[this.index] || null); }
    nextMeta() {
      return this.index + 1 < this._metas.length
        ? clone(this._metas[this.index + 1] || null) : null;
    }
    /* Retag the current entry without touching its snapshot. */
    setCurrentMeta(meta) {
      this._metas[this.index] = meta ? clone(meta) : null;
      return this.currentMeta();
    }

    _tokenize(snap) {
      const ids = [];
      let tokenized;
      try {
        tokenized = transformSnapshot(snap, 'tokenize',
          { store: this._store, collect: ids });
      } catch (e) {
        this._store.prune(); // drop anything interned before the throw
        throw e;
      }
      return { snap: tokenized, ids, key: JSON.stringify(tokenized) };
    }
    _retain(ids) { ids.forEach((id) => this._store.retain(id)); }
    _releaseSnap(snap) {
      const ids = [];
      collectTokenIds(snap, null, ids);
      ids.forEach((id) => this._store.release(id));
    }

    /* Record the state AFTER a mutation. Returns true when a step
       was added/replaced. A snapshot identical to the current one
       is a no-op: it pushes nothing and — importantly — does not
       truncate the redo tail (clicking a box, a drag that ends
       where it started, a debounced duplicate notice…).
       opts.coalesceKey merges a burst of same-kind edits (typing,
       slider drags, colour-picker streams) into one step when they
       land within opts.coalesceMs of the previous one. */
    push(snap, opts) {
      const options = opts || {};
      const next = this._tokenize(snap);
      if (next.key === this._keys[this.index]) {
        this._store.prune(); // discarded candidate interns nothing new
        return false;
      }
      const now = typeof options.now === 'number' ? options.now : Date.now();
      const windowMs = typeof options.coalesceMs === 'number'
        ? options.coalesceMs : DEFAULT_COALESCE_MS;
      const coalesce = options.coalesceKey &&
        options.coalesceKey === this._coalesceKey &&
        this.index === this.stack.length - 1 &&
        this.index > 0 &&
        now - this._coalesceAt <= windowMs;
      if (coalesce) {
        // Typing then deleting back to the pre-burst state cancels
        // the step entirely instead of leaving a duplicate snapshot.
        if (next.key === this._keys[this.index - 1]) {
          this._releaseSnap(this.stack.pop());
          this._keys.pop();
          this._metas.pop();
          this.index = this.stack.length - 1;
        } else {
          this._releaseSnap(this.stack[this.index]);
          this.stack[this.index] = next.snap;
          this._keys[this.index] = next.key;
          if (options.meta !== undefined) {
            this._metas[this.index] = options.meta ? clone(options.meta) : null;
          }
          this._retain(next.ids);
        }
      } else {
        for (let i = this.index + 1; i < this.stack.length; i++) {
          this._releaseSnap(this.stack[i]); // drop redo tail
        }
        this.stack.length = this.index + 1;
        this._keys.length = this.index + 1;
        this._metas.length = this.index + 1;
        this.stack.push(next.snap);
        this._keys.push(next.key);
        this._metas.push(options.meta ? clone(options.meta) : null);
        this._retain(next.ids);
        if (this.stack.length > this.cap) {
          this._releaseSnap(this.stack.shift());
          this._keys.shift();
          this._metas.shift();
        }
        this.index = this.stack.length - 1;
      }
      this._store.prune();
      this._coalesceKey = options.coalesceKey || null;
      this._coalesceAt = now;
      return true;
    }

    /* Replace the current snapshot without adding a step — for
       automatic corrections the user never made (image aspect
       self-heal, field normalisation) that must not become an undo
       step nor leave history disagreeing with the live page. */
    amendCurrent(snap) {
      const next = this._tokenize(snap);
      if (next.key === this._keys[this.index]) {
        this._store.prune();
        return false;
      }
      this._releaseSnap(this.stack[this.index]);
      this.stack[this.index] = next.snap;
      this._keys[this.index] = next.key;
      this._retain(next.ids);
      this._store.prune();
      return true;
    }

    undo() {
      if (!this.canUndo()) return null;
      this.index--;
      this._coalesceKey = null;
      return this.current();
    }

    redo() {
      if (!this.canRedo()) return null;
      this.index++;
      this._coalesceKey = null;
      return this.current();
    }

    reset(snap) {
      const next = this._tokenize(snap);
      this.stack.forEach((entry) => this._releaseSnap(entry));
      this.stack = [next.snap];
      this._keys = [next.key];
      this._metas = [null];
      this._retain(next.ids);
      this._store.prune();
      this.index = 0;
      this._coalesceKey = null;
      this._coalesceAt = 0;
    }

    /* Tokenized stack + side store: each distinct large string is
       exported once in `blobs`, however many snapshots use it. */
    exportState() {
      const blobs = {};
      this._store.byId.forEach((value, id) => { blobs[id] = value; });
      return {
        stack: this.stack.map((entry) =>
          transformSnapshot(entry, 'clone', {})),
        metas: this._metas.map((meta) => clone(meta || null)),
        index: this.index,
        blobs,
      };
    }

    /* Accepts exportState output and the old plain-stack format
       ({stack, index} with dataUrls inline). On any malformed
       input — including a token whose blob is missing — returns
       false and leaves this history untouched. */
    importState(state) {
      if (!state || !Array.isArray(state.stack) || !state.stack.length) {
        return false;
      }
      const blobs = state.blobs && typeof state.blobs === 'object'
        ? state.blobs : {};
      const store = new InternStore();
      const offset = Math.max(0, state.stack.length - this.cap);
      const stack = [];
      const keys = [];
      const metas = [];
      try {
        state.stack.slice(offset).forEach((entry, i) => {
          const ids = [];
          const tokenized = transformSnapshot(entry, 'import',
            { store, blobs, collect: ids });
          ids.forEach((id) => store.retain(id));
          stack.push(tokenized);
          keys.push(JSON.stringify(tokenized));
          const meta = Array.isArray(state.metas)
            ? state.metas[offset + i] : null;
          metas.push(meta && typeof meta === 'object' ? clone(meta) : null);
        });
      } catch (e) {
        return false;
      }
      store.prune();
      this._store = store;
      this.stack = stack;
      this._keys = keys;
      this._metas = metas;
      this.index = Math.max(0, Math.min(stack.length - 1,
        (Number(state.index) || 0) - offset));
      this._coalesceKey = null;
      this._coalesceAt = 0;
      return true;
    }
  }

  return { FIELDS, DEFAULT_CAP, DEFAULT_COALESCE_MS, INTERN_THRESHOLD,
    clone, snapshotPage, applySnapshot, snapshotsEqual,
    undoActionForKey, PageHistory };
});
