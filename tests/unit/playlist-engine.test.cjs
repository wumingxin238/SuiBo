'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  PlaybackQueue,
  REPEAT_MODES,
  NEXT_REPEAT_MODE,
  PLAYBACK_MODES,
  NEXT_PLAYBACK_MODE
} = require('../../src/renderer/playlist-engine.js');

const ITEMS = [
  { id: 'a', title: 'Alpha' },
  { id: 'b', title: 'Bravo' },
  { id: 'c', title: 'Charlie' },
  { id: 'd', title: 'Delta' }
];

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function make(options = {}) {
  return new PlaybackQueue({ items: ITEMS, ...options });
}

function playFirst(queue) {
  return queue.playItem(queue.items[0].id);
}

test('repeat modes are exported and cycle off -> all -> one -> off', () => {
  assert.deepEqual(REPEAT_MODES, ['off', 'all', 'one']);
  assert.deepEqual(NEXT_REPEAT_MODE, { off: 'all', all: 'one', one: 'off' });

  const queue = make({ repeatMode: 'off' });
  assert.equal(queue.cycleRepeatMode(), 'all');
  assert.equal(queue.cycleRepeatMode(), 'one');
  assert.equal(queue.cycleRepeatMode(), 'off');
  assert.equal(queue.repeatMode, 'off');
  assert.equal(queue.cycleRepeatMode(), 'all');
});

test('setRepeatMode ignores invalid values and accepts only known modes', () => {
  const queue = make({ repeatMode: 'bogus' });
  assert.equal(queue.repeatMode, 'all');
  assert.equal(queue.setRepeatMode('one'), 'one');
  assert.equal(queue.setRepeatMode('sometimes'), 'one');
  assert.equal(queue.repeatMode, 'one');
});

test('the unified playback mode cycles all -> one -> shuffle -> off -> all', () => {
  assert.deepEqual(PLAYBACK_MODES, ['all', 'one', 'shuffle', 'off']);
  assert.deepEqual(NEXT_PLAYBACK_MODE, { all: 'one', one: 'shuffle', shuffle: 'off', off: 'all' });

  const queue = make();
  assert.equal(queue.playbackMode, 'all');
  assert.equal(queue.cyclePlaybackMode(), 'one');
  assert.deepEqual([queue.repeatMode, queue.shuffle], ['one', false]);
  assert.equal(queue.cyclePlaybackMode(), 'shuffle');
  assert.deepEqual([queue.repeatMode, queue.shuffle], ['all', true]);
  assert.equal(queue.cyclePlaybackMode(), 'off');
  assert.deepEqual([queue.repeatMode, queue.shuffle], ['off', false]);
  assert.equal(queue.cyclePlaybackMode(), 'all');
  assert.deepEqual([queue.repeatMode, queue.shuffle], ['all', false]);
});

test('setPlaybackMode is exclusive, ignores invalid values and preserves the current item', () => {
  const queue = make({ random: seeded(17) });
  queue.playItem('b');
  assert.equal(queue.setPlaybackMode('one'), 'one');
  assert.equal(queue.orderPos, 1);
  assert.equal(queue.setPlaybackMode('shuffle'), 'shuffle');
  assert.equal(queue.order[0], 'b', 'opening random playback anchors the current item first');
  assert.deepEqual([queue.repeatMode, queue.shuffle], ['all', true]);
  assert.equal(queue.setPlaybackMode('off'), 'off');
  assert.deepEqual(queue.order, ['a', 'b', 'c', 'd'], 'leaving shuffle restores natural order around the current item');
  assert.equal(queue.orderPos, 1);
  assert.equal(queue.setPlaybackMode('all'), 'all');
  assert.equal(queue.setPlaybackMode('bogus'), 'all');
  assert.equal(queue.currentId, 'b');
});

test('unified shuffle, repeat-one and sequential modes keep their end-of-item behavior', () => {
  const one = make({ repeatMode: 'one' });
  playFirst(one);
  assert.equal(one.playbackMode, 'one');
  assert.equal(one.selectNext({ auto: true }).replay, true);
  assert.equal(one.currentId, 'a');

  const shuffle = make({ random: seeded(9) });
  playFirst(shuffle);
  shuffle.setPlaybackMode('shuffle');
  const pass = [shuffle.currentId];
  for (let index = 0; index < 3; index += 1) {
    const result = shuffle.selectNext({ auto: true });
    assert.equal(result.ended, false);
    pass.push(result.item.id);
  }
  assert.equal(new Set(pass).size, 4);
  assert.equal(shuffle.repeatMode, 'all');
  assert.equal(shuffle.selectNext({ auto: true }).wrapped, true);

  const sequential = make({ repeatMode: 'off' });
  playFirst(sequential);
  for (let index = 0; index < 3; index += 1) sequential.selectNext({ auto: true });
  assert.equal(sequential.selectNext({ auto: true }).ended, true);
  assert.equal(sequential.currentId, 'd');
});

test('with no current item, next selects the first natural-order item', () => {
  const queue = make({ repeatMode: 'off' });
  assert.equal(queue.currentItem, null);
  assert.equal(queue.length, 4);
  assert.equal(queue.canGoNext(), true);
  assert.equal(queue.canGoPrevious(), false);
  assert.deepEqual(queue.selectNext(), { item: ITEMS[0], ended: false, replay: false, wrapped: false, reshuffled: false });
  assert.equal(queue.currentId, 'a');
  assert.equal(queue.orderPos, 0);
  assert.equal(queue.canGoPrevious(), false);
});

test('sequential autoplay runs a -> b -> c -> d and then stops when repeat is off', () => {
  const queue = make({ repeatMode: 'off' });
  playFirst(queue);
  const seen = [queue.currentId];
  for (let index = 0; index < 3; index += 1) {
    const result = queue.selectNext({ auto: true });
    assert.equal(result.item.id, 'bcd'[index]);
    assert.equal(result.ended, false);
    seen.push(queue.currentId);
  }
  assert.deepEqual(seen, ['a', 'b', 'c', 'd']);
  assert.equal(queue.canGoNext(), false);
  assert.equal(queue.canGoPrevious(), true);

  const stop = queue.selectNext({ auto: true });
  assert.equal(stop.item, null);
  assert.equal(stop.ended, true);
  assert.equal(stop.replay, false);
  // Trying to advance past the end does not destroy the current selection.
  assert.equal(queue.currentId, 'd');
  assert.equal(queue.orderPos, 3);

  // Manual next uses the same boundary rule.
  assert.equal(queue.selectNext().item, null);
  assert.equal(queue.currentId, 'd');
});

test('manual next at the end of a non-wrapping list reports the same end result', () => {
  const queue = make({ repeatMode: 'off' });
  queue.playItem('d');
  const result = queue.selectNext();
  assert.equal(result.item, null);
  assert.equal(result.ended, true);
  assert.equal(queue.currentItem.id, 'd');
});

test('repeat all wraps from the last item to the first and can go both directions', () => {
  const queue = make({ repeatMode: 'all' });
  queue.playItem('d');
  assert.equal(queue.canGoNext(), true);
  const wrapped = queue.selectNext({ auto: true });
  assert.equal(wrapped.item.id, 'a');
  assert.equal(wrapped.wrapped, true);
  assert.equal(wrapped.item.id, queue.order[0]);
  assert.equal(queue.orderPos, 0);

  const back = queue.selectPrevious();
  assert.equal(back.item.id, 'd');
  assert.equal(back.wrapped, true);
  assert.equal(queue.orderPos, 3);

  const forced = queue.selectNext();
  assert.equal(forced.item.id, 'a');
  assert.equal(forced.wrapped, true);
});

test('repeat one restarts the current item on natural end but manual next still advances', () => {
  const queue = make({ repeatMode: 'one' });
  queue.playItem('b');
  const replay = queue.selectNext({ auto: true });
  assert.equal(replay.item.id, 'b');
  assert.equal(replay.replay, true);
  assert.equal(replay.ended, false);
  assert.equal(queue.currentId, 'b');
  assert.equal(queue.orderPos, 1);

  // Repeated automatic ends keep asking for a replay.
  assert.equal(queue.selectNext({ auto: true }).replay, true);
  assert.equal(queue.currentId, 'b');

  const manual = queue.selectNext({ auto: false });
  assert.equal(manual.item.id, 'c');
  assert.equal(manual.replay, false);
  assert.equal(queue.currentId, 'c');
});

test('previous moves backward and obeys wrap mode boundaries', () => {
  const off = make({ repeatMode: 'off' });
  off.playItem('b');
  assert.equal(off.selectPrevious().item.id, 'a');
  const atStart = off.selectPrevious();
  assert.equal(atStart.item, null);
  assert.equal(atStart.wrapped, false);
  assert.equal(off.currentId, 'a');

  const all = make({ repeatMode: 'all' });
  all.playItem('a');
  assert.equal(all.selectPrevious().item.id, 'd');
});

test('peekNext reports the next item without mutating playback position', () => {
  const queue = make({ repeatMode: 'off' });
  queue.playItem('a');
  assert.equal(queue.peekNext().id, 'b');
  assert.equal(queue.currentId, 'a');
  assert.equal(queue.orderPos, 0);

  queue.playItem('d');
  assert.equal(queue.peekNext(), null);
  queue.setRepeatMode('all');
  assert.equal(queue.peekNext().id, 'a');
  assert.equal(queue.currentId, 'd');
});

test('clearCurrent keeps the library and lets the next selection start from the top', () => {
  const queue = make({ repeatMode: 'off' });
  queue.playItem('c');
  queue.clearCurrent();
  assert.equal(queue.currentId, null);
  assert.equal(queue.currentItem, null);
  assert.equal(queue.orderPos, -1);
  assert.equal(queue.length, 4);
  assert.equal(queue.selectNext().item.id, 'a');
  assert.equal(queue.canGoPrevious(), false);
});

test('setItems preserves a still-existing current selection and its natural position', () => {
  const queue = make({ repeatMode: 'off' });
  queue.playItem('b');
  queue.setItems([ITEMS[0], ITEMS[1], ITEMS[2]]);
  assert.equal(queue.currentId, 'b');
  assert.equal(queue.orderPos, 1);
  assert.equal(queue.currentItem.title, 'Bravo');
  assert.equal(queue.selectNext().item.id, 'c');
});

test('setItems drops a removed current selection and keeps the library consistent', () => {
  const queue = make();
  queue.playItem('b');
  queue.setItems([ITEMS[0], ITEMS[2], ITEMS[3]]);
  assert.equal(queue.currentId, null);
  assert.equal(queue.currentItem, null);
  assert.equal(queue.orderPos, -1);
  assert.equal(queue.byId.has('b'), false);
  assert.deepEqual(queue.order, ['a', 'c', 'd']);
  assert.equal(queue.selectNext().item.id, 'a');
});

test('setItems with an empty list clears everything', () => {
  const queue = make();
  queue.playItem('c');
  queue.setItems([]);
  assert.equal(queue.length, 0);
  assert.equal(queue.currentId, null);
  assert.equal(queue.orderPos, -1);
  assert.deepEqual(queue.order, []);
  assert.equal(queue.canGoNext(), false);
  assert.equal(queue.canGoPrevious(), false);
  assert.equal(queue.peekNext(), null);
  assert.equal(queue.selectNext().item, null);
  assert.equal(queue.selectNext().ended, true);
  assert.equal(queue.selectPrevious().item, null);
});

test('retainItems removes members without changing snapshot order or the current cursor', () => {
  const queue = new PlaybackQueue({
    items: [ITEMS[3], ITEMS[1], ITEMS[0], ITEMS[2]],
    repeatMode: 'off'
  });
  queue.playItem('a');
  assert.equal(queue.orderPos, 2);
  queue.retainItems(new Set(['d', 'a', 'c', 'unknown']));
  assert.deepEqual(queue.items.map((item) => item.id), ['d', 'a', 'c']);
  assert.deepEqual(queue.order, ['d', 'a', 'c']);
  assert.equal(queue.currentId, 'a');
  assert.equal(queue.orderPos, 1);
  assert.equal(queue.byId.has('b'), false);
  assert.equal(queue.selectNext().item.id, 'c');
  assert.equal(queue.selectNext().ended, true);
});

test('retainItems drops a removed current item unless it is explicitly kept', () => {
  const queue = make({ repeatMode: 'all' });
  queue.playItem('b');
  queue.retainItems(new Set(['a', 'c', 'd']));
  assert.equal(queue.currentId, null);
  assert.equal(queue.orderPos, -1);
  assert.deepEqual(queue.order, ['a', 'c', 'd']);
  assert.equal(queue.selectNext().item.id, 'a');
});

test('retainItems keeps a deleted current item as the front anchor while other members retain order', () => {
  const queue = new PlaybackQueue({
    items: [ITEMS[1], ITEMS[0], ITEMS[3], ITEMS[2]],
    repeatMode: 'all'
  });
  queue.playItem('b');
  queue.retainItems(new Set(['a', 'd']), { keepMissingCurrent: true });
  assert.deepEqual(queue.items.map((item) => item.id), ['b', 'a', 'd']);
  assert.deepEqual(queue.order, ['b', 'a', 'd']);
  assert.equal(queue.currentItem.id, 'b');
  assert.equal(queue.orderPos, 0);
  assert.equal(queue.selectNext({ auto: true }).item.id, 'a');
  queue.playItem('b');
  queue.retainItems([], { keepMissingCurrent: true });
  assert.deepEqual(queue.items.map((item) => item.id), ['b']);
  assert.deepEqual(queue.order, ['b']);
  assert.equal(queue.orderPos, 0);
  assert.equal(queue.selectNext({ auto: true }).item.id, 'b');
  assert.equal(queue.setRepeatMode('off'), 'off');
  assert.equal(queue.selectNext({ auto: true }).ended, true);
});

test('retainItems preserves the surviving shuffled order rather than reshuffling or restoring natural order', () => {
  const queue = make({ shuffle: true, random: seeded(31), repeatMode: 'all' });
  queue.playItem('c');
  const previousOrder = queue.order.slice();
  const allowed = new Set(['a', 'c', 'd']);
  queue.retainItems(allowed);
  assert.deepEqual(queue.items.map((item) => item.id), ['a', 'c', 'd']);
  assert.deepEqual(queue.order, previousOrder.filter((id) => allowed.has(id)));
  assert.equal(queue.currentId, 'c');
  assert.equal(queue.orderPos, queue.order.indexOf('c'));

  queue.retainItems(new Set(['a', 'd']), { keepMissingCurrent: true });
  assert.deepEqual(queue.order, ['c', ...previousOrder.filter((id) => id === 'a' || id === 'd')]);
  assert.equal(queue.orderPos, 0);
  assert.equal(queue.currentId, 'c');
});

test('playItem ignores unknown ids and restores an existing selection after reordering', () => {
  const queue = make();
  assert.equal(queue.playItem('nope'), null);
  assert.equal(queue.currentId, null);
  queue.playItem('c');
  queue.setItems([ITEMS[3], ITEMS[2], ITEMS[1]]);
  assert.equal(queue.currentId, 'c');
  const restored = queue.playItem('c');
  assert.equal(restored.id, 'c');
  assert.equal(queue.orderPos, queue.order.indexOf('c'));
});

test('shuffle produces a permutation with the current item anchored first', () => {
  const queue = make({ shuffle: true, random: seeded(7) });
  assert.notEqual(queue.currentId, 'a');
  assert.deepEqual([...queue.order].sort(), ['a', 'b', 'c', 'd']);
  assert.equal(queue.orderPos, -1);

  // Playing an item that is already in the shuffled order moves the cursor and
  // does not reshuffle the list under the user's feet.
  const before = queue.order.slice();
  queue.playItem('c');
  assert.deepEqual(queue.order, before);
  assert.equal(queue.orderPos, queue.order.indexOf('c'));
  assert.deepEqual([...queue.order].sort(), ['a', 'b', 'c', 'd']);

  // Enabling shuffle while an item is current is the operation that anchors
  // the current item at the front of the fresh randomized order.
  queue.setShuffle(false);
  queue.playItem('c');
  queue.setShuffle(true);
  assert.equal(queue.order[0], 'c');
  assert.equal(queue.orderPos, 0);
});

test('shuffle with no current plays every item once before wrapping, and never repeats the boundary item twice', () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const queue = make({ shuffle: true, random: seeded(seed), repeatMode: 'all' });
    const first = queue.selectNext().item.id;
    const visited = [first];
    for (let index = 1; index < 4; index += 1) {
      const result = queue.selectNext({ auto: true });
      assert.equal(result.wrapped, false);
      assert.equal(result.reshuffled, false);
      visited.push(result.item.id);
    }
    assert.deepEqual([...visited].sort(), ['a', 'b', 'c', 'd'], 'each item once in the first shuffle cycle');

    const boundaryPrevious = queue.currentId;
    const wrap = queue.selectNext({ auto: true });
    assert.equal(wrap.wrapped, true);
    assert.equal(wrap.reshuffled, true);
    assert.equal(wrap.item.id, queue.order[0]);
    assert.notEqual(wrap.item.id, boundaryPrevious, 'reshuffle must not immediately repeat the boundary track');
    assert.deepEqual([...queue.order].sort(), ['a', 'b', 'c', 'd'], 'reshuffle keeps every item exactly once');
    assert.equal(queue.orderPos, 0);
  }
});

test('manual next and previous walk the current shuffled order without reshuffling mid-list', () => {
  const queue = make({ shuffle: true, random: seeded(99), repeatMode: 'off' });
  const order = queue.order.slice();
  assert.equal(queue.selectNext().item.id, order[0]);
  assert.equal(queue.selectNext().item.id, order[1]);
  assert.equal(queue.selectNext().item.id, order[2]);
  assert.equal(queue.selectPrevious().item.id, order[1]);
  assert.equal(queue.selectNext().item.id, order[2]);
  assert.equal(queue.selectNext().item.id, order[3]);
  // End of the shuffled list with repeat off stops.
  assert.equal(queue.selectNext().item, null);
  assert.deepEqual(queue.order, order);
  assert.equal(queue.canGoNext(), false);
});

test('turning shuffle off restores natural order around the current item; turning it on anchors current', () => {
  const queue = make({ repeatMode: 'all' });
  queue.playItem('c');
  queue.setShuffle(true);
  assert.equal(queue.shuffle, true);
  assert.equal(queue.order[0], 'c');
  assert.equal(queue.orderPos, 0);
  assert.equal(queue.canGoNext(), true);
  assert.equal(queue.canGoPrevious(), true);

  queue.setShuffle(false);
  assert.equal(queue.shuffle, false);
  assert.deepEqual(queue.order, ['a', 'b', 'c', 'd']);
  assert.equal(queue.orderPos, 2);
  assert.equal(queue.selectNext().item.id, 'd');
});

test('shuffle works with one item and with an empty queue', () => {
  const single = new PlaybackQueue({ items: [ITEMS[0]], shuffle: true, repeatMode: 'all' });
  assert.deepEqual(single.order, ['a']);
  assert.equal(single.selectNext().item.id, 'a');
  const wrap = single.selectNext({ auto: true });
  assert.equal(wrap.item.id, 'a');
  assert.equal(wrap.wrapped, true);
  assert.equal(wrap.replay, false);
  // A single-item list wraps to the same item as a fresh pass, not a repeat-one replay.
  assert.equal(single.currentId, 'a');

  const empty = new PlaybackQueue({ items: [], shuffle: true });
  empty.setShuffle(false);
  empty.setShuffle(true);
  assert.deepEqual(empty.order, []);
  assert.equal(empty.orderPos, -1);
  assert.equal(empty.selectNext().item, null);
});

test('random source is injectable and out-of-range values cannot break the order', () => {
  const values = [0, 1, -2, 2, 0.999];
  let index = 0;
  const queue = make({ shuffle: true, random: () => values[index++ % values.length] });
  assert.deepEqual([...queue.order].sort(), ['a', 'b', 'c', 'd']);
});

test('setItems can preserve a shuffled order while re-sorting the displayed items', () => {
  const queue = make({ shuffle: true, random: seeded(23), repeatMode: 'all' });
  queue.playItem('b');
  const shuffledOrder = queue.order.slice();
  const resorted = [queue.items[2], queue.items[0], queue.items[3], queue.items[1]];
  queue.setItems(resorted, { preserveOrder: true });
  assert.deepEqual(queue.order, shuffledOrder);
  assert.equal(queue.currentId, 'b');
  assert.equal(queue.orderPos, shuffledOrder.indexOf('b'));
  assert.deepEqual(queue.items.map((item) => item.id), ['c', 'a', 'd', 'b']);
  // A changed set cannot keep an order containing removed ids.
  queue.setItems(resorted.slice(0, 3), { preserveOrder: true });
  assert.equal(queue.currentId, null);
  assert.deepEqual([...queue.order].sort(), ['a', 'c', 'd']);
  // Switching back to sequential playback uses the latest item order.
  queue.setShuffle(false);
  assert.deepEqual(queue.order, ['c', 'a', 'd']);
});

test('play-next moves an item after the current one once in shuffle and works in sequential order', () => {
  const queue = make({ shuffle: true, random: seeded(8), repeatMode: 'all' });
  queue.playItem(queue.order[1]);
  const picked = queue.order[3];
  assert.equal(queue.moveAfterCurrent(picked), true);
  const currentPosition = queue.order.indexOf(queue.currentId);
  assert.equal(queue.order[currentPosition + 1], picked);
  assert.equal(queue.orderPos, currentPosition);
  assert.equal(queue.pendingAdvanceOne, true);
  assert.equal(queue.peekNext().id, picked);
  assert.equal(queue.selectNext({ auto: true }).item.id, picked);
  assert.equal(queue.pendingAdvanceOne, false);

  const sequential = make({ repeatMode: 'off' });
  sequential.playItem('a');
  assert.equal(sequential.moveAfterCurrent('d'), true);
  assert.equal(sequential.selectNext({ auto: true }).item.id, 'd');
  assert.equal(sequential.selectNext({ auto: true }).item.id, 'b');
  assert.equal(sequential.selectNext({ auto: true }).item.id, 'c');
  assert.equal(sequential.selectNext({ auto: true }).item, null);
  // With repeat off the queue keeps its last current item after a natural end,
  // so the listener can still pin a track directly after it.
  assert.equal(sequential.moveAfterCurrent('a'), true);
  assert.equal(sequential.peekNext().id, 'a');
  assert.equal(sequential.selectNext({ auto: true }).item.id, 'a');
  assert.equal(sequential.pendingAdvanceOne, false);
  assert.equal(sequential.moveAfterCurrent('a'), false);
  assert.equal(sequential.moveAfterCurrent('missing'), false);
});

test('play-next honors repeat-one exactly once, then repeats the new current item', () => {
  const queue = make({ repeatMode: 'one' });
  queue.playItem('a');
  assert.equal(queue.moveAfterCurrent('c'), true);
  let next = queue.selectNext({ auto: true });
  assert.equal(next.item.id, 'c');
  assert.equal(next.replay, false);
  next = queue.selectNext({ auto: true });
  assert.equal(next.item.id, 'c');
  assert.equal(next.replay, true);
  // Manually selecting another item cancels the pending pin.
  assert.equal(queue.moveAfterCurrent('d'), true);
  queue.playItem('b');
  assert.equal(queue.pendingAdvanceOne, false);
  assert.equal(queue.selectNext({ auto: true }).item.id, 'b');
  // Ordinary repeat-one behavior remains intact without a pin.
  assert.equal(queue.selectNext({ auto: true }).replay, true);
  // Previous also clears any pending pin.
  const other = make({ repeatMode: 'all' });
  other.playItem('b');
  other.moveAfterCurrent('d');
  other.selectPrevious();
  assert.equal(other.pendingAdvanceOne, false);
});

test('a 12-item randomized stress run keeps invariants across all repeat modes', () => {
  const items = Array.from({ length: 12 }, (_, index) => ({ id: `t${index}`, index }));
  for (let seed = 1; seed <= 12; seed += 1) {
    for (const repeatMode of REPEAT_MODES) {
      for (const shuffle of [false, true]) {
        const queue = new PlaybackQueue({ items, repeatMode, shuffle, random: seeded(seed * 31 + (shuffle ? 7 : 0)) });
        queue.playItem(items[seed % items.length].id);
        let currentItems = items;
        for (let step = 0; step < 60; step += 1) {
          const before = queue.currentId;
          const modeBefore = queue.repeatMode;
          const action = (step + seed) % 7;
          if (action === 0) {
            const result = queue.selectNext({ auto: true });
            if (result.item) assert.equal(result.item.id, queue.currentId);
            if (modeBefore === 'one' && before) assert.equal(result.replay, true);
            if (!result.item) assert.equal(result.ended, true);
            if (modeBefore === 'off' && result.ended) assert.equal(queue.currentId, before);
          } else if (action === 1) {
            const result = queue.selectNext({ auto: false });
            if (result.item) {
              assert.ok(items.some((item) => item.id === result.item.id));
              assert.equal(result.item.id, queue.currentId);
            }
          } else if (action === 2) {
            const result = queue.selectPrevious();
            if (result.item) assert.equal(result.item.id, queue.currentId);
          } else if (action === 3) {
            queue.setShuffle(!queue.shuffle);
            assert.deepEqual([...queue.order].sort(), currentItems.map((item) => item.id).sort());
          } else if (action === 4) {
            queue.cycleRepeatMode();
          } else if (action === 5) {
            queue.playItem(items[(step * 5 + seed) % items.length].id);
          } else {
            const subset = items.filter((_, index) => (index + step) % 13 !== 0);
            queue.setItems(subset);
            currentItems = subset;
            if (queue.currentId) assert.ok(subset.some((item) => item.id === queue.currentId));
            else assert.equal(queue.currentItem, null);
            if (subset.length === 0) {
              queue.setItems(items);
              currentItems = items;
              queue.playItem(items[0].id);
            }
          }
          assert.deepEqual([...queue.order].sort(), queue.items.map((item) => item.id).sort());
          assert.equal(new Set(queue.order).size, queue.items.length);
          if (queue.currentId) {
            assert.equal(queue.orderPos, queue.order.indexOf(queue.currentId));
            assert.equal(queue.currentId, queue.currentItem.id);
          } else {
            assert.equal(queue.orderPos, -1);
          }
        }
      }
    }
  }
});
