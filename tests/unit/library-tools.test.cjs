'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Library = require('../../src/renderer/library-tools.js');

const items = [
  { id: 'a', path: 'C:\\Lib\\a.mp4', relativePath: 'a.mp4', title: '第2集', kind: 'video', size: 300, modifiedAt: 3000, extension: 'mp4' },
  { id: 'b', path: 'C:\\Lib\\b.mp4', relativePath: 'b.mp4', title: '第10集', kind: 'video', size: 100, modifiedAt: 1000, extension: 'mp4' },
  { id: 'c', path: 'C:\\Lib\\c.mp3', relativePath: 'c.mp3', title: 'B-side', kind: 'audio', size: 200, modifiedAt: 2000, extension: 'mp3' }
];

test('natural order keeps source order and its direction reverses it', () => {
  assert.deepEqual(Library.sortItems(items, { key: 'natural' }).map((item) => item.id), ['a', 'b', 'c']);
  assert.deepEqual(Library.sortItems(items, { key: 'natural', direction: 'desc' }).map((item) => item.id), ['c', 'b', 'a']);
  assert.deepEqual(items.map((item) => item.id), ['a', 'b', 'c']);
});

test('title sorting is numeric-aware and does not mutate the source', () => {
  assert.deepEqual(Library.sortItems(items, { key: 'title' }).map((item) => item.id), ['a', 'b', 'c']);
  assert.deepEqual(Library.sortItems(items, { key: 'title', direction: 'desc' }).map((item) => item.id), ['c', 'b', 'a']);
});

test('modified time and size sort in both directions with stable ties', () => {
  assert.deepEqual(Library.sortItems(items, { key: 'modified' }).map((item) => item.id), ['b', 'c', 'a']);
  assert.deepEqual(Library.sortItems(items, { key: 'modified', direction: 'desc' }).map((item) => item.id), ['a', 'c', 'b']);
  assert.deepEqual(Library.sortItems(items, { key: 'size' }).map((item) => item.id), ['b', 'c', 'a']);
  assert.deepEqual(Library.sortItems(items, { key: 'size', direction: 'desc' }).map((item) => item.id), ['a', 'c', 'b']);
  const tied = [items[0], { ...items[0], id: 'a2' }, items[1]];
  assert.deepEqual(Library.sortItems(tied, { key: 'size', direction: 'desc' }).map((item) => item.id), ['a', 'a2', 'b']);
});

test('duration sorting puts unknown durations at the end in both directions', () => {
  const durations = new Map([['a', 30], ['c', 10]]);
  assert.deepEqual(Library.sortItems(items, { key: 'duration', durations }).map((item) => item.id), ['c', 'a', 'b']);
  assert.deepEqual(Library.sortItems(items, { key: 'duration', direction: 'desc', durations }).map((item) => item.id), ['a', 'c', 'b']);
  assert.deepEqual(Library.sortItems(items, { key: 'duration' }).map((item) => item.id), ['a', 'b', 'c']);
  assert.deepEqual(Library.sortItems(items, { key: 'manual' }).map((item) => item.id), ['a', 'b', 'c']);
});

test('manual order restores stored relative paths and appends newly discovered items', () => {
  const restored = Library.applyManualOrder(items, ['c.mp3', 'a.mp4']);
  assert.deepEqual(restored.map((item) => item.id), ['c', 'a', 'b']);
  assert.deepEqual(Library.toManualOrder(restored), ['c.mp3', 'a.mp4', 'b.mp4']);
  assert.deepEqual(Library.applyManualOrder(items, ['missing.mp4']).map((item) => item.id), ['a', 'b', 'c']);
});

test('moveItem handles before/after in both directions and rejects invalid moves', () => {
  assert.deepEqual(Library.moveItem(items, 'c', 'a', 'before').map((item) => item.id), ['c', 'a', 'b']);
  assert.deepEqual(Library.moveItem(items, 'a', 'c', 'after').map((item) => item.id), ['b', 'c', 'a']);
  assert.deepEqual(Library.moveItem(items, 'a', 'b', 'before').map((item) => item.id), ['a', 'b', 'c']);
  assert.deepEqual(Library.moveItem(items, 'a', 'a', 'before').map((item) => item.id), ['a', 'b', 'c']);
  assert.deepEqual(Library.moveItem(items, 'missing', 'a', 'before').map((item) => item.id), ['a', 'b', 'c']);
});

test('recent folders are case-insensitive deduplicated, pinned first, and bounded', () => {
  let list = [];
  for (let index = 0; index < 10; index += 1) {
    list = Library.recordRecentFolder(list, {
      path: `C:\\Media\\Folder-${index}${index === 0 ? '\\' : ''}`,
      lastItemTitle: `Track ${index}`,
      openedAt: 1000 + index
    });
  }
  assert.equal(list.length, 8);
  assert.ok(!list.some((entry) => entry.path === 'C:\\Media\\Folder-0'));
  assert.ok(!list.some((entry) => entry.path === 'C:\\Media\\Folder-1'));
  assert.equal(list[0].path, 'C:\\Media\\Folder-9');

  list = Library.recordRecentFolder(list, { path: 'c:/media/folder-5/', openedAt: 5000 });
  assert.equal(list[0].path, 'c:/media/folder-5/');
  assert.equal(list[0].lastItemTitle, 'Track 5');
  assert.equal(list.length, 8);

  list = Library.pinRecentFolder(list, 'C:\\Media\\Folder-3', true);
  assert.equal(list[0].path, 'C:\\Media\\Folder-3');
  for (let index = 20; index < 36; index += 1) {
    list = Library.recordRecentFolder(list, { path: `C:\\Media\\New-${index}`, openedAt: 6000 + index });
  }
  assert.equal(list[0].path, 'C:\\Media\\Folder-3');
  assert.equal(list.length, 9);
  assert.ok(list.some((entry) => entry.path === 'C:\\Media\\Folder-3'));

  list = Library.pinRecentFolder(list, 'C:\\Media\\Folder-3', false);
  assert.ok(!list.some((entry) => entry.path === 'C:\\Media\\Folder-3'));
});

test('recent folder metadata removes cleanly and updates the last played item', () => {
  let list = [
    { path: 'C:\\A', name: 'A', lastItemTitle: '', lastItemId: '', openedAt: 1, pinned: false },
    { path: 'C:\\B', name: 'B', lastItemTitle: '', lastItemId: '', openedAt: 2, pinned: false }
  ];
  list = Library.updateRecentFolderItem(list, 'c:\\a', { id: 'C:\\A\\x.mp4', title: 'x' });
  assert.equal(list[0].lastItemTitle, 'x');
  assert.equal(list[0].lastItemId, 'C:\\A\\x.mp4');
  const same = Library.updateRecentFolderItem(list, 'C:\\A', { id: 'C:\\A\\x.mp4', title: 'x' });
  assert.equal(same, list);
  const removed = Library.removeRecentFolder(list, 'C:/a/');
  assert.deepEqual(removed.map((entry) => entry.path), ['C:\\B']);
  assert.deepEqual(Library.normalizeRecentFolders([{ path: '' }, { path: 'C:\\A', openedAt: 1 }, { path: 'c:\\a\\', openedAt: 5 }]).map((entry) => entry.name), ['A']);
});

test('relative time labels stay readable across ranges', () => {
  const now = new Date(2026, 11, 27, 12, 0, 0).getTime();
  assert.equal(Library.formatRelativeTime(now - 20 * 1000, now), '刚刚');
  assert.equal(Library.formatRelativeTime(now - 5 * 60000, now), '5 分钟前');
  assert.equal(Library.formatRelativeTime(now - 3 * 3600000, now), '3 小时前');
  assert.equal(Library.formatRelativeTime(now - 30 * 3600000, now), '昨天');
  assert.equal(Library.formatRelativeTime(now - 3 * 86400000, now), '3 天前');
  assert.match(Library.formatRelativeTime(now - 10 * 86400000, now), /月.*日/);
  assert.equal(Library.formatRelativeTime(0, now), '');
});

test('favorites toggle add/remove, deduplicate, and preserve metadata', () => {
  const now = 1000;
  let favorites = Library.toggleFavoriteList([], items[0], { folderPath: 'C:\\Lib', folderName: 'Lib', now });
  assert.equal(favorites.length, 1);
  assert.deepEqual(favorites[0], {
    path: 'C:\\Lib\\a.mp4', name: 'a.mp4', title: '第2集', kind: 'video', extension: 'MP4',
    relativePath: 'a.mp4', parentFolder: '', folderPath: 'C:\\Lib', folderName: 'Lib', addedAt: now,
    size: 300, modifiedAt: 3000
  });
  favorites = Library.toggleFavoriteList(favorites, { id: 'c:\\lib\\A.mp4', path: 'c:/lib/a.mp4', title: 'changed' }, { now: 2000 });
  assert.equal(favorites.length, 0);
  favorites = Library.toggleFavoriteList([], items[0], { now: 1 });
  favorites = Library.toggleFavoriteList(favorites, items[1], { now: 2 });
  const normalized = Library.normalizeFavorites([...favorites, { ...favorites[0], title: 'duplicate' }]);
  assert.deepEqual(normalized.map((entry) => entry.title), ['第10集', '第2集']);
  assert.equal(normalized[1].size, 300);
  assert.equal(normalized[1].modifiedAt, 3000);
});

test('saved favorites rebuild playable file URLs across Windows path forms', () => {
  assert.equal(Library.filePathToUrl('C:\\Library\\a b#c?.mp4'), 'file:///C:/Library/a%20b%23c%3F.mp4');
  assert.equal(Library.filePathToUrl('C:/音乐/01 晨光.mp3'), 'file:///C:/%E9%9F%B3%E4%B9%90/01%20%E6%99%A8%E5%85%89.mp3');
  assert.equal(Library.filePathToUrl('\\\\server\\share\\a b.mp3'), 'file://server/share/a%20b.mp3');
  assert.equal(Library.filePathToUrl('file:///C:/already.mp4'), 'file:///C:/already.mp4');
  assert.equal(Library.filePathToUrl(''), '');
});

test('recently played moves an existing file to the front and keeps the newest 60', () => {
  let recent = Library.recordRecentPlayedList([], items[0], { folderPath: 'C:\\Lib', folderName: 'Lib', now: 100 });
  recent = Library.recordRecentPlayedList(recent, items[1], { now: 200 });
  recent = Library.recordRecentPlayedList(recent, { ...items[0], title: 'new title' }, { now: 300 });
  assert.deepEqual(recent.map((entry) => entry.title), ['new title', '第10集']);
  assert.equal(recent[0].playedAt, 300);
  for (let index = 0; index < 80; index += 1) {
    recent = Library.recordRecentPlayedList(recent, { ...items[2], id: `x${index}`, path: `C:\\Lib\\x${index}.mp3` }, { now: 400 + index, limit: 60 });
  }
  assert.equal(recent.length, 60);
  assert.equal(recent[0].title, 'B-side');
  assert.equal(Library.normalizeFavorites('not-an-array').length, 0);
  assert.equal(Library.normalizeRecentPlayed([{ path: 'x', kind: 'other' }]).length, 0);
});

test('manual orders are stored per folder, bounded, and newest folders survive', () => {
  let orders = {};
  for (let index = 0; index < 11; index += 1) {
    orders = Library.storeManualOrder(orders, `C:\\Folder-${index}`, items, 100 + index);
  }
  assert.equal(Object.keys(orders).length, 8);
  assert.ok(!orders[Library.normalizePathKey('C:\\Folder-0')]);
  assert.ok(orders[Library.normalizePathKey('C:\\Folder-10')]);
  assert.deepEqual(orders[Library.normalizePathKey('C:\\Folder-10')].order, ['a.mp4', 'b.mp4', 'c.mp3']);
  assert.deepEqual(Library.normalizeManualOrders(null), {});
  assert.deepEqual(Library.normalizeManualOrders({ x: { order: [1, '', null], updatedAt: 4 } }), {});
});

test('accelerator normalization handles aliases, ordering, invalid keys, and defaults', () => {
  assert.equal(Library.normalizeAccelerator('alt+ctrl+space'), 'Control+Alt+Space');
  assert.equal(Library.normalizeAccelerator('Meta + Shift + F5'), 'Shift+Super+F5');
  assert.equal(Library.normalizeAccelerator('Control+Shift+a'), 'Control+Shift+A');
  assert.equal(Library.normalizeAccelerator('Shift+A'), '');
  assert.equal(Library.normalizeAccelerator('A'), '');
  assert.equal(Library.normalizeAccelerator('Control+Alt+Space+Q'), '');
  assert.equal(Library.normalizeAccelerator('Control+Control+A'), '');
  assert.equal(Library.normalizeAccelerator('Moon+A'), '');
  assert.equal(Library.normalizeAccelerator('Control+Alt+VolumeUp'), '');

  assert.deepEqual(Library.normalizeShortcuts(null), { ...Library.DEFAULT_SHORTCUTS });
  assert.deepEqual(Library.normalizeShortcuts({ togglePlayback: 'Alt+Control+T', nextTrack: 'also bad' }), {
    togglePlayback: 'Control+Alt+T',
    previousTrack: 'Control+Alt+Left',
    nextTrack: 'Control+Alt+Right',
    toggleWindow: 'Control+Alt+S'
  });
  const duplicate = Library.normalizeShortcuts({
    togglePlayback: 'Control+Alt+K', previousTrack: 'Control+Alt+K', nextTrack: 'bad', toggleWindow: 'bad'
  });
  assert.equal(duplicate.togglePlayback, 'Control+Alt+K');
  assert.equal(duplicate.previousTrack, 'Control+Alt+Left');
  assert.equal(duplicate.nextTrack, 'Control+Alt+Right');
  assert.equal(duplicate.toggleWindow, 'Control+Alt+S');
});

test('shortcut capture builds normalized accelerators from keyboard events', () => {
  assert.equal(Library.buildAcceleratorFromEvent({ code: 'Space', key: ' ', ctrlKey: true, shiftKey: true }), 'Control+Shift+Space');
  assert.equal(Library.buildAcceleratorFromEvent({ code: 'ArrowLeft', key: 'ArrowLeft', altKey: true, metaKey: true }), 'Alt+Super+Left');
  assert.equal(Library.buildAcceleratorFromEvent({ code: 'KeyK', key: 'k', ctrlKey: true, altKey: true }), 'Control+Alt+K');
  assert.equal(Library.buildAcceleratorFromEvent({ code: 'Digit4', key: '4', ctrlKey: true }), 'Control+4');
  assert.equal(Library.buildAcceleratorFromEvent({ code: 'Numpad7', key: '7', altKey: true }), 'Alt+num7');
  assert.equal(Library.buildAcceleratorFromEvent({ code: 'F11', key: 'F11', metaKey: true }), 'Super+F11');
  assert.equal(Library.buildAcceleratorFromEvent({ code: 'KeyA', key: 'a', ctrlKey: true, altKey: true }), 'Control+Alt+A');
  assert.equal(Library.buildAcceleratorFromEvent({ code: 'ShiftLeft', key: 'Shift', shiftKey: true }), '');
  assert.equal(Library.buildAcceleratorFromEvent({ code: 'KeyA', key: 'a', shiftKey: true }), '');
  assert.equal(Library.buildAcceleratorFromEvent({ code: 'KeyA', key: 'a', ctrlKey: true, altKey: true, shiftKey: true }), 'Control+Alt+Shift+A');
  assert.equal(Library.formatAccelerator('Ctrl+Alt+Left'), 'Ctrl + Alt + ←');
  assert.equal(Library.formatAccelerator('Super+PageDown'), 'Win + PgDn');
});

test('playback rate accepts only the supported presets', () => {
  assert.deepEqual(Array.from(Library.PLAYBACK_RATES), [0.5, 0.75, 1, 1.25, 1.5, 2]);
  for (const rate of Library.PLAYBACK_RATES) assert.equal(Library.normalizePlaybackRate(String(rate)), rate);
  for (const invalid of [0, -1, 3, NaN, Infinity, null, undefined, 'fast', {}]) {
    assert.equal(Library.normalizePlaybackRate(invalid), 1);
  }
});

test('removing a recent-played entry deletes only that path and leaves the input untouched', () => {
  const source = [
    { path: 'E:\\WMX\\Videos\\b.mp4', title: 'B', kind: 'video', playedAt: 30 },
    { path: 'E:\\WMX\\Videos\\a.mp4', title: 'A', kind: 'video', playedAt: 20 },
    { path: 'E:\\WMX\\Videos\\c.mp4', title: 'C', kind: 'video', playedAt: 10 }
  ];
  const snapshot = JSON.stringify(source);
  const removed = Library.removeRecentPlayed(source, { path: 'e:/wmx/videos/B.MP4' });
  assert.deepEqual(removed.map((entry) => entry.title), ['A', 'C']);
  assert.equal(JSON.stringify(source), snapshot, 'removing history must not mutate the old list');
  assert.deepEqual(Library.removeRecentPlayed(removed, 'unknown.mp4').map((entry) => entry.title), ['A', 'C']);
  assert.deepEqual(Library.removeRecentPlayed(removed, '').map((entry) => entry.title), ['A', 'C']);
  assert.deepEqual(Library.removeRecentPlayed(removed, removed[0]).map((entry) => entry.title), ['C']);
});
