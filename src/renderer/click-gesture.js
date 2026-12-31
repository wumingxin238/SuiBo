(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.SuiBoClick = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /**
   * One left-button gesture on the video surface. The first click waits for a
   * possible second click; a second click in that window consumes both clicks
   * and becomes one fullscreen gesture. There is no native dblclick handling.
   */
  class VideoClickGesture {
    constructor({ delay = 220, onSingle, onDouble, now = () => Date.now(),
      setTimer = (fn, ms) => setTimeout(fn, ms), clearTimer = (id) => clearTimeout(id) } = {}) {
      this.delay = Math.max(0, Number(delay) || 0);
      this.onSingle = onSingle || (() => {});
      this.onDouble = onDouble || (() => {});
      this.now = now;
      this.setTimer = setTimer;
      this.clearTimer = clearTimer;
      this.timer = null;
      this.lastClickAt = -Infinity;
    }

    setDelay(value) {
      this.delay = Math.max(0, Number(value) || 0);
      this.cancel();
    }

    cancel() {
      if (this.timer === null) return false;
      this.clearTimer(this.timer);
      this.timer = null;
      this.lastClickAt = -Infinity;
      return true;
    }

    click() {
      const timestamp = this.now();
      if (this.timer !== null && timestamp - this.lastClickAt <= this.delay) {
        this.cancel();
        this.onDouble();
        return 'double';
      }
      if (this.timer !== null) this.clearTimer(this.timer);
      this.lastClickAt = timestamp;
      this.timer = this.setTimer(() => {
        if (this.timer === null) return;
        this.timer = null;
        this.lastClickAt = -Infinity;
        this.onSingle();
      }, this.delay);
      return 'pending';
    }
  }

  return { CLICK_DELAY_MS: 220, VideoClickGesture };
}));
