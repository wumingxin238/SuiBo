const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

const { VideoClickGesture, CLICK_DELAY_MS } = require('../../src/renderer/click-gesture.js');
const { PlaybackQueue } = require('../../src/renderer/playlist-engine.js');
const PathMigration = require('../../src/renderer/path-migration.js');
const { validateRenameStem, renameMediaFile } = require('../../src/main/media-rename.cjs');

function clock() {
  let now = 0;
  let id = 0;
  let tasks = [];
  return {
    now: () => now,
    setTimer(fn, delay) { const task = { id: ++id, at: now + delay, fn }; tasks.push(task); return task.id; },
    clearTimer(target) { tasks = tasks.filter((task) => task.id !== target); },
    advance(ms) {
      const until = now + ms;
      while (true) {
        const due = tasks.filter((task) => task.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        tasks = tasks.filter((task) => task !== due);
        now = due.at;
        due.fn();
      }
      now = until;
    }
  };
}

function gesture(delay) {
  const time = clock();
  const calls = [];
  const g = new VideoClickGesture({
    delay, now: time.now, setTimer: time.setTimer, clearTimer: time.clearTimer,
    onSingle: () => calls.push('single'), onDouble: () => calls.push('double')
  });
  return { g, time, calls };
}

test('single click waits 220 ms by default, then toggles exactly once', () => {
  assert.equal(CLICK_DELAY_MS, 220);
  const { g, time, calls } = gesture();
  assert.equal(g.click(), 'pending');
  time.advance(219);
  assert.deepEqual(calls, []);
  time.advance(1);
  assert.deepEqual(calls, ['single']);
  time.advance(1000);
  assert.deepEqual(calls, ['single']);
});

test('two left clicks inside the window cancel the toggle and become one fullscreen gesture', () => {
  const { g, time, calls } = gesture();
  g.click();
  time.advance(120);
  assert.equal(g.click(), 'double');
  time.advance(1000);
  assert.deepEqual(calls, ['double']);
  // Slow separate clicks are two independent toggles, not a fullscreen request.
  g.click(); time.advance(220);
  g.click(); time.advance(220);
  assert.deepEqual(calls, ['double', 'single', 'single']);
});

test('cancel, delay changes and first click already consumed cannot leave a stale toggle', () => {
  const { g, time, calls } = gesture(300);
  g.click(); time.advance(100); assert.equal(g.cancel(), true);
  time.advance(500); assert.deepEqual(calls, []);
  g.click(); g.setDelay(140); time.advance(500); assert.deepEqual(calls, []);
  g.click(); time.advance(140); assert.deepEqual(calls, ['single']);
  assert.equal(g.click(), 'pending'); time.advance(200);
  assert.deepEqual(calls, ['single', 'single']);
});

function item(id, extra = {}) {
  return { id, path: `C:/Media/${id}`, name: id, relativePath: `${id}.mp4`, url: `file:///C:/Media/${id}`, ...extra };
}

test('replacing a queue id keeps sequential cursor and order', () => {
  const queue = new PlaybackQueue();
  const a = item('a'); const b = item('b'); const c = item('c'); const d = item('d');
  queue.setItems([a, b, c, d]);
  queue.playItem('b');
  const c2 = item('c-renamed');
  assert.equal(queue.replaceItemId('c', c2), true);
  assert.deepEqual(queue.items.map((entry) => entry.id), ['a', 'b', 'c-renamed', 'd']);
  assert.deepEqual(queue.order, ['a', 'b', 'c-renamed', 'd']);
  assert.equal(queue.currentId, 'b');
  assert.equal(queue.orderPos, 1);
  assert.equal(queue.selectNext().item.id, 'c-renamed');
  assert.equal(queue.selectNext().item.id, 'd');
});

test('renaming the current shuffled item preserves the active pass and its pending play-next', () => {
  const entries = ['a', 'b', 'c', 'd', 'e'].map((id) => item(id));
  const queue = new PlaybackQueue({ items: entries, shuffle: true, random: () => 0.3 });
  queue.playItem('b');
  const originalOrder = queue.order.slice();
  assert.equal(queue.moveAfterCurrent('e'), true);
  const pinnedOrder = queue.order.slice();
  assert.equal(queue.pendingAdvanceOne, true);
  const b2 = item('b-renamed');
  assert.equal(queue.replaceItemId('b', b2), true);
  assert.equal(queue.currentItem.id, 'b-renamed');
  assert.ok(originalOrder.length === 5);
  assert.equal(queue.orderPos, pinnedOrder.indexOf('b'));
  assert.deepEqual(queue.order, pinnedOrder.map((id) => id === 'b' ? 'b-renamed' : id));
  assert.equal(queue.pendingAdvanceOne, true);
  assert.equal(queue.shuffle, true);
  assert.equal(queue.selectNext({ auto: true }).item.id, 'e');
  assert.equal(queue.pendingAdvanceOne, false);
});

test('replacement rejects collisions and invalid ids without mutating the queue', () => {
  const queue = new PlaybackQueue();
  queue.setItems([item('a'), item('b')]);
  queue.playItem('a');
  const before = JSON.stringify(queue.items);
  assert.equal(queue.replaceItemId('a', item('b')), false);
  assert.equal(queue.replaceItemId('missing', item('x')), false);
  assert.equal(queue.replaceItemId('a', { ...item('a2'), id: '' }), false);
  assert.equal(JSON.stringify(queue.items), before);
  assert.equal(queue.currentId, 'a');
  assert.equal(queue.replaceItemId('a', item('a', { title: 'updated' })), true);
  assert.equal(queue.currentItem.title, 'updated');
});

test('rename validation accepts useful Unicode and rejects unsafe Windows names', () => {
  for (const name of ['夏日午后', 'Family Trip 2026', '🎬 旅行日记', 'A (final) - 2']) {
    assert.equal(validateRenameStem(name, '.mp4').ok, true, name);
  }
  for (const name of ['', 'a/b', 'a\\b', 'a:b', 'a*b', 'a?b', 'a"b', 'a<b', 'a>b', 'a|b', 'a\u0001', 'tail ', 'tail.', 'CON', 'aux', 'Nul.foo', 'com1', 'LPT9', '.', '..']) {
    assert.equal(validateRenameStem(name, '.mp4').ok, false, name);
  }
  assert.equal(validateRenameStem('好'.repeat(300), '.mp4').code, 'too-long');
  assert.equal(validateRenameStem(undefined, '.mp4').code, 'invalid');
});

test('rename file changes only the basename, keeps extension and bytes, and never overwrites', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'suibo-rename-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const oldPath = path.join(dir, '旧名字.mp4');
  const bytes = Buffer.from([0, 1, 2, 3, 250, 251, 252, 253]);
  await fs.writeFile(oldPath, bytes);
  const supported = (file) => /\.(mp4|mp3)$/i.test(file);
  const result = await renameMediaFile(oldPath, '海边 日落🎬', { fs, isSupportedMedia: supported });
  assert.equal(result.ok, true);
  assert.equal(path.basename(result.path), '海边 日落🎬.mp4');
  assert.deepEqual(await fs.readFile(result.path), bytes);
  await assert.rejects(fs.stat(oldPath), { code: 'ENOENT' });

  const other = path.join(dir, '已有.mp4');
  await fs.writeFile(other, 'keep-me');
  const collision = await renameMediaFile(result.path, '已有', { fs, isSupportedMedia: supported });
  assert.equal(collision.ok, false);
  assert.equal(collision.code, 'exists');
  assert.equal(await fs.readFile(other, 'utf8'), 'keep-me');
  assert.deepEqual(await fs.readFile(result.path), bytes);
  assert.equal((await renameMediaFile(path.join(dir, 'missing.mp4'), '新名字', { fs, isSupportedMedia: supported })).code, 'not-found');
  assert.equal((await renameMediaFile(result.path, '新名字', { fs, isSupportedMedia: () => false })).ok, false);
});

test('case-only rename uses a temporary sibling and rolls back when the final step fails', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'suibo-case-test-'));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const oldPath = path.join(dir, 'Clip.MP4');
  await fs.writeFile(oldPath, 'video');
  const supported = (file) => /\.mp4$/i.test(file);
  const result = await renameMediaFile(oldPath, 'CLIP', { fs, isSupportedMedia: supported, makeToken: () => 'case' });
  assert.equal(result.ok, true);
  assert.equal(path.basename(result.path), 'CLIP.MP4');
  assert.equal(await fs.readFile(result.path, 'utf8'), 'video');

  let calls = 0;
  const flaky = {
    lstat: fs.lstat,
    async rename(from, to) {
      calls += 1;
      if (calls === 2) throw Object.assign(new Error('simulated'), { code: 'EIO' });
      return fs.rename(from, to);
    }
  };
  const failed = await renameMediaFile(result.path, 'clip', { fs: flaky, isSupportedMedia: supported, makeToken: () => 'rollback' });
  assert.equal(failed.ok, false);
  assert.equal(path.basename(result.path), 'CLIP.MP4');
  assert.equal(await fs.readFile(result.path, 'utf8'), 'video');
});

test('rename migrates settings paths, stamps, durations, relative manual order and last-item pointers', () => {
  const oldItem = item('C:/Media/电影/旧名字.mp4', {
    path: 'C:/Media/电影/旧名字.mp4', id: 'C:\\Media\\电影\\旧名字.mp4', name: '旧名字.mp4',
    title: '旧名字', relativePath: '电影/旧名字.mp4', folderName: '电影', extension: '.mp4'
  });
  const newItem = PathMigration.renamedItem(oldItem, 'C:\\Media\\电影\\海边.mp4', '海边.mp4', '海边', 'file:///C:/Media/New');
  const settings = {
    favorites: [{ path: oldItem.path, title: '旧名字', addedAt: 123 }, { path: 'D:/other.mp4', addedAt: 999 }],
    recentPlayed: [{ path: oldItem.id, title: '旧名字', playedAt: 456 }],
    mediaDurations: { 'c:\\media\\电影\\旧名字.mp4': 12.5, 'D:/other.mp4': 2 },
    manualOrders: { folder: { order: ['电影/其他.mp4', '电影/旧名字.mp4'], updatedAt: 88 } },
    recentFolders: [{ path: 'C:/Media', lastItemId: oldItem.id, lastItemTitle: '旧名字' }],
    lastItemId: oldItem.path
  };
  const stamp = JSON.stringify(settings);
  const patch = PathMigration.migrateSettings(settings, oldItem, newItem);
  assert.equal(JSON.stringify(settings), stamp, 'does not mutate input');
  assert.equal(patch.favorites.length, 2);
  assert.equal(patch.favorites[0].path, newItem.path);
  assert.equal(patch.favorites[0].title, '海边');
  assert.equal(patch.favorites[0].addedAt, 123);
  assert.equal(patch.favorites[1].path, 'D:/other.mp4');
  assert.equal(patch.recentPlayed[0].path, newItem.path);
  assert.equal(patch.recentPlayed[0].playedAt, 456);
  assert.equal(patch.mediaDurations[newItem.path], 12.5);
  assert.equal(Object.keys(patch.mediaDurations).length, 2);
  assert.deepEqual(patch.manualOrders.folder, { order: ['电影/其他.mp4', '电影/海边.mp4'], updatedAt: 88 });
  assert.equal(patch.recentFolders[0].lastItemId, newItem.id);
  assert.equal(patch.recentFolders[0].lastItemTitle, '海边');
  assert.equal(patch.lastItemId, newItem.path);
  assert.equal(newItem.relativePath, '电影/海边.mp4');
  assert.equal(newItem.title, '海边');
  assert.equal(newItem.extension, '.mp4');
});
