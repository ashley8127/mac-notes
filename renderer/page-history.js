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
 * Every field is plain JSON already (that is how pages persist), so
 * snapshots are deep-cloned with JSON and compared the same way.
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

  function clone(value) {
    return value == null ? value : JSON.parse(JSON.stringify(value));
  }

  /* Snapshot the undoable fields of a page. strokesOverride lets the
     host pass the DrawEngine's live strokes (page.strokes is only
     synced back on save/unmount, so it can lag one stroke behind). */
  function snapshotPage(page, strokesOverride) {
    const src = page || {};
    const snap = {};
    FIELDS.forEach((field) => {
      const value = field === 'strokes' && strokesOverride !== undefined
        ? strokesOverride : src[field];
      snap[field] = clone(Array.isArray(value) ? value : []);
    });
    return snap;
  }

  /* Write a snapshot back onto a page (fresh clones, so later edits
     never mutate the stored snapshot). Returns the page. */
  function applySnapshot(page, snap) {
    const clean = snapshotPage(snap);
    FIELDS.forEach((field) => { page[field] = clean[field]; });
    return page;
  }

  function snapshotsEqual(a, b) {
    return JSON.stringify(snapshotPage(a)) ===
      JSON.stringify(snapshotPage(b));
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

  class PageHistory {
    constructor(initial, cap) {
      this.cap = Math.max(2, cap || DEFAULT_CAP);
      this.stack = [snapshotPage(initial)];
      this.index = 0;
      this._coalesceKey = null;
      this._coalesceAt = 0;
    }

    get size() { return this.stack.length; }
    canUndo() { return this.index > 0; }
    canRedo() { return this.index < this.stack.length - 1; }
    current() { return clone(this.stack[this.index]); }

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
      const next = snapshotPage(snap);
      if (JSON.stringify(next) ===
          JSON.stringify(this.stack[this.index])) return false;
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
        if (JSON.stringify(next) ===
            JSON.stringify(this.stack[this.index - 1])) {
          this.stack.pop();
          this.index = this.stack.length - 1;
        } else {
          this.stack[this.index] = next;
        }
      } else {
        this.stack.length = this.index + 1; // drop redo tail
        this.stack.push(next);
        if (this.stack.length > this.cap) this.stack.shift();
        this.index = this.stack.length - 1;
      }
      this._coalesceKey = options.coalesceKey || null;
      this._coalesceAt = now;
      return true;
    }

    /* Replace the current snapshot without adding a step — for
       automatic corrections the user never made (image aspect
       self-heal, field normalisation) that must not become an undo
       step nor leave history disagreeing with the live page. */
    amendCurrent(snap) {
      const next = snapshotPage(snap);
      if (JSON.stringify(next) ===
          JSON.stringify(this.stack[this.index])) return false;
      this.stack[this.index] = next;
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
      this.stack = [snapshotPage(snap)];
      this.index = 0;
      this._coalesceKey = null;
      this._coalesceAt = 0;
    }

    exportState() {
      return { stack: clone(this.stack), index: this.index };
    }

    importState(state) {
      if (!state || !Array.isArray(state.stack) || !state.stack.length) {
        return false;
      }
      this.stack = state.stack.slice(-this.cap).map((s) => snapshotPage(s));
      this.index = Math.max(0, Math.min(this.stack.length - 1,
        Number(state.index) || 0));
      this._coalesceKey = null;
      return true;
    }
  }

  return { FIELDS, DEFAULT_CAP, DEFAULT_COALESCE_MS, clone, snapshotPage,
    applySnapshot, snapshotsEqual, undoActionForKey, PageHistory };
});
