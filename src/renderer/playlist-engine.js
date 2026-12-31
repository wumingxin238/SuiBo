(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.SuiBoQueue = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const REPEAT_MODES = ['off', 'all', 'one'];
  const NEXT_REPEAT_MODE = { off: 'all', all: 'one', one: 'off' };
  // The player exposes one exclusive playback mode. The lower-level queue
  // keeps repeat and shuffle independently configurable for its own API.
  const PLAYBACK_MODES = ['all', 'one', 'shuffle', 'off'];
  const NEXT_PLAYBACK_MODE = { all: 'one', one: 'shuffle', shuffle: 'off', off: 'all' };

  /**
   * Pure playback-order state machine. It owns no timers, DOM or media elements,
   * which keeps sequential / repeat / shuffle behavior deterministic and testable.
   */
  class PlaybackQueue {
    constructor({ items = [], repeatMode = 'all', shuffle = false, random = Math.random } = {}) {
      this.random = typeof random === 'function' ? random : Math.random;
      this.repeatMode = REPEAT_MODES.includes(repeatMode) ? repeatMode : 'all';
      this.shuffle = Boolean(shuffle);
      this.items = [];
      this.byId = new Map();
      this.order = [];
      this.orderPos = -1;
      this.currentId = null;
      this.pendingAdvanceOne = false;
      this.setItems(items);
    }

    get currentItem() {
      if (!this.currentId) return null;
      return this.byId.get(this.currentId) || null;
    }

    get length() {
      return this.items.length;
    }

    get playbackMode() {
      if (this.shuffle) return 'shuffle';
      if (this.repeatMode === 'one') return 'one';
      if (this.repeatMode === 'off') return 'off';
      return 'all';
    }

    setPlaybackMode(mode) {
      if (!PLAYBACK_MODES.includes(mode)) return this.playbackMode;
      if ((mode === 'shuffle') !== this.shuffle) this.setShuffle(mode === 'shuffle');
      // Shuffle always walks a full pass and then reshuffles. The remaining
      // modes correspond directly to the two other repeat settings.
      this.setRepeatMode(mode === 'one' ? 'one' : mode === 'off' ? 'off' : 'all');
      return this.playbackMode;
    }

    cyclePlaybackMode() {
      return this.setPlaybackMode(NEXT_PLAYBACK_MODE[this.playbackMode]);
    }

    setItems(items, { preserveOrder = false } = {}) {
      this.items = Array.isArray(items) ? items.slice() : [];
      this.byId = new Map(this.items.map((item) => [item.id, item]));
      if (this.currentId && !this.byId.has(this.currentId)) this.currentId = null;

      if (!this.items.length) {
        this.order = [];
        this.orderPos = -1;
        this.currentId = null;
        this.pendingAdvanceOne = false;
        return this;
      }

      // Re-sorting an already grouped queue should not cause a new shuffle.
      // Keep the current randomized order only while it still covers exactly
      // the same set of items.
      if (preserveOrder && this.shuffle
        && this.order.length === this.items.length
        && this.order.every((id) => this.byId.has(id))) {
        if (this.currentId) this.orderPos = this.order.indexOf(this.currentId);
        return this;
      }

      if (this.shuffle) {
        this.order = this._shuffledIds(this.currentId ? { anchorFirst: this.currentId } : {});
      } else {
        this.order = this.items.map((item) => item.id);
      }
      this.orderPos = this.currentId ? this.order.indexOf(this.currentId) : -1;
      this.pendingAdvanceOne = false;
      return this;
    }

    /**
     * Remove members from an already ordered queue without regenerating its
     * order. Snapshot-backed queues such as Recent use this so a history
     * update never silently moves the current item or reshuffles the others.
     * A removed current item can stay as a hidden anchor, keeping playback
     * alive when its history record is deleted.
     */
    retainItems(allowedIds, { keepMissingCurrent = false } = {}) {
      const allowed = allowedIds instanceof Set ? allowedIds : new Set(allowedIds || []);
      const previousCurrent = this.currentItem;
      const keepCurrent = Boolean(keepMissingCurrent && previousCurrent && !allowed.has(previousCurrent.id));

      if (keepCurrent) {
        this.items = [
          previousCurrent,
          ...this.items.filter((item) => item.id !== previousCurrent.id && allowed.has(item.id))
        ];
        this.order = [
          previousCurrent.id,
          ...this.order.filter((id) => id !== previousCurrent.id && allowed.has(id))
        ];
      } else {
        this.items = this.items.filter((item) => allowed.has(item.id));
        this.order = this.order.filter((id) => allowed.has(id));
      }
      this.byId = new Map(this.items.map((item) => [item.id, item]));
      if (this.currentId && !this.byId.has(this.currentId)) this.currentId = null;
      this.orderPos = this.currentId ? this.order.indexOf(this.currentId) : -1;
      if (this.currentId && this.orderPos < 0) {
        if (this.shuffle) this.order = [this.currentId, ...this.order.filter((id) => id !== this.currentId)];
        else this.order = this.items.map((item) => item.id);
        this.orderPos = this.order.indexOf(this.currentId);
      }
      if (!this.items.length) {
        this.order = [];
        this.orderPos = -1;
        this.currentId = null;
      }
      this.pendingAdvanceOne = false;
      return this;
    }

    setRepeatMode(mode) {
      if (REPEAT_MODES.includes(mode)) this.repeatMode = mode;
      return this.repeatMode;
    }

    cycleRepeatMode() {
      this.repeatMode = NEXT_REPEAT_MODE[this.repeatMode];
      return this.repeatMode;
    }

    setShuffle(enabled) {
      const next = Boolean(enabled);
      if (next === this.shuffle) return this.shuffle;
      this.shuffle = next;

      if (!this.items.length) {
        this.order = [];
        this.orderPos = -1;
        return this.shuffle;
      }

      if (this.shuffle) {
        this.order = this._shuffledIds(this.currentId ? { anchorFirst: this.currentId } : {});
      } else {
        this.order = this.items.map((item) => item.id);
      }
      this.orderPos = this.currentId ? this.order.indexOf(this.currentId) : -1;
      this.pendingAdvanceOne = false;
      return this.shuffle;
    }

    playItem(id) {
      if (!this.byId.has(id)) return null;
      this.currentId = id;
      let position = this.order.indexOf(id);
      if (position < 0) {
        this._reorderWithAnchor(id);
        position = this.order.indexOf(id);
      }
      this.orderPos = position;
      this.pendingAdvanceOne = false;
      return this.currentItem;
    }

    clearCurrent() {
      this.currentId = null;
      this.orderPos = -1;
      this.pendingAdvanceOne = false;
      return this;
    }

    /** Rename an item without changing its place in the queue or shuffle pass. */
    replaceItemId(oldId, nextItem) {
      if (!this.byId.has(oldId) || !nextItem || typeof nextItem.id !== 'string' || !nextItem.id) return false;
      if (oldId === nextItem.id) {
        this.items = this.items.map((item) => (item.id === oldId ? nextItem : item));
        this.byId.set(oldId, nextItem);
        return true;
      }
      if (this.byId.has(nextItem.id)) return false;
      this.items = this.items.map((item) => (item.id === oldId ? nextItem : item));
      this.byId.delete(oldId);
      this.byId.set(nextItem.id, nextItem);
      this.order = this.order.map((id) => (id === oldId ? nextItem.id : id));
      if (this.currentId === oldId) this.currentId = nextItem.id;
      this.orderPos = this.currentId ? this.order.indexOf(this.currentId) : -1;
      return true;
    }

    _reorderWithAnchor(anchorId) {
      if (this.shuffle) this.order = this._shuffledIds({ anchorFirst: anchorId });
      else this.order = this.items.map((item) => item.id);
    }

    selectNext({ auto = false } = {}) {
      if (!this.items.length) {
        return { item: null, ended: true, replay: false, wrapped: false, reshuffled: false };
      }

      if (!this.currentId || this.orderPos < 0 || this.orderPos >= this.order.length) {
        this.orderPos = 0;
        this.currentId = this.order[0];
        this.pendingAdvanceOne = false;
        return { item: this.currentItem, ended: false, replay: false, wrapped: false, reshuffled: false };
      }

      // "Repeat one" only controls what happens after a track naturally ends.
      // Explicitly pressing Next still advances to another item.
      if (auto && this.repeatMode === 'one') {
        if (this.pendingAdvanceOne && this.orderPos < this.order.length - 1) {
          this.pendingAdvanceOne = false;
          this.orderPos += 1;
          this.currentId = this.order[this.orderPos];
          return { item: this.currentItem, ended: false, replay: false, wrapped: false, reshuffled: false };
        }
        return { item: this.currentItem, ended: false, replay: true, wrapped: false, reshuffled: false };
      }

      this.pendingAdvanceOne = false;
      if (this.orderPos < this.order.length - 1) {
        this.orderPos += 1;
        this.currentId = this.order[this.orderPos];
        return { item: this.currentItem, ended: false, replay: false, wrapped: false, reshuffled: false };
      }

      if (this.repeatMode === 'all') {
        const previous = this.currentId;
        let reshuffled = false;
        if (this.shuffle && this.items.length > 1) {
          this.order = this._shuffledIds({ avoidFirst: previous });
          reshuffled = true;
        }
        this.orderPos = 0;
        this.currentId = this.order[0];
        return { item: this.currentItem, ended: false, replay: false, wrapped: true, reshuffled };
      }

      return { item: null, ended: true, replay: false, wrapped: false, reshuffled: false };
    }

    selectPrevious() {
      if (!this.items.length || !this.currentId || this.orderPos < 0) {
        return { item: null, ended: false, wrapped: false };
      }
      this.pendingAdvanceOne = false;
      if (this.orderPos > 0) {
        this.orderPos -= 1;
        this.currentId = this.order[this.orderPos];
        return { item: this.currentItem, ended: false, wrapped: false };
      }
      if (this.repeatMode === 'all') {
        this.orderPos = this.order.length - 1;
        this.currentId = this.order[this.orderPos];
        return { item: this.currentItem, ended: false, wrapped: true };
      }
      return { item: null, ended: false, wrapped: false };
    }

    canGoNext() {
      if (!this.items.length) return false;
      if (!this.currentId) return true;
      return this.orderPos < this.order.length - 1 || this.repeatMode === 'all';
    }

    canGoPrevious() {
      if (!this.items.length || !this.currentId) return false;
      return this.orderPos > 0 || this.repeatMode === 'all';
    }

    peekNext() {
      if (!this.items.length) return null;
      if (!this.currentId) return this.byId.get(this.order[0]) || null;
      if (this.orderPos < this.order.length - 1) return this.byId.get(this.order[this.orderPos + 1]) || null;
      if (this.repeatMode === 'all') return this.byId.get(this.order[0]) || null;
      return null;
    }

    /**
     * Pin an item directly after the current one in the effective order.
     * With repeat-one enabled this consumes the pin once when the current item
     * ends naturally, then returns to repeating the newly current item.
     */
    moveAfterCurrent(id) {
      if (!this.byId.has(id)) return false;
      if (!this.currentId || this.currentId === id) return false;
      let position = this.order.indexOf(id);
      if (position < 0) {
        this._reorderWithAnchor(this.currentId);
        position = this.order.indexOf(id);
        this.orderPos = this.order.indexOf(this.currentId);
      }
      if (position < 0 || this.orderPos < 0) return false;
      this.order.splice(position, 1);
      const currentPosition = this.order.indexOf(this.currentId);
      if (currentPosition < 0) return false;
      this.order.splice(currentPosition + 1, 0, id);
      this.orderPos = currentPosition;
      this.pendingAdvanceOne = true;
      return true;
    }

    _shuffledIds({ anchorFirst = null, avoidFirst = null } = {}) {
      const allIds = this.items.map((item) => item.id);
      if (allIds.length <= 1) return allIds;

      const shuffle = (list) => {
        const result = list.slice();
        for (let index = result.length - 1; index > 0; index -= 1) {
          const target = Math.floor(this.random() * (index + 1));
          const safeTarget = Math.max(0, Math.min(index, target));
          [result[index], result[safeTarget]] = [result[safeTarget], result[index]];
        }
        return result;
      };

      if (anchorFirst && allIds.includes(anchorFirst)) {
        return [anchorFirst, ...shuffle(allIds.filter((id) => id !== anchorFirst))];
      }

      if (avoidFirst && allIds.includes(avoidFirst)) {
        const pool = shuffle(allIds.filter((id) => id !== avoidFirst));
        const insertAt = 1 + Math.floor(this.random() * pool.length);
        pool.splice(Math.max(1, Math.min(pool.length, insertAt)), 0, avoidFirst);
        return pool;
      }

      return shuffle(allIds);
    }
  }

  return {
    PlaybackQueue,
    REPEAT_MODES,
    NEXT_REPEAT_MODE,
    PLAYBACK_MODES,
    NEXT_PLAYBACK_MODE
  };
}));
