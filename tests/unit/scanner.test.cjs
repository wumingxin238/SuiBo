'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const scanner = require('../../src/main/scanner.cjs');

const { scanFolder, getMediaKind, isSupportedMedia, MAX_ITEMS } = scanner;
const fixtures = path.resolve(__dirname, '..', 'fixtures');

test('media extensions are classified case-insensitively across audio and video', () => {
  assert.equal(getMediaKind('.mp3'), 'audio');
  assert.equal(getMediaKind('FLAC'), 'audio');
  assert.equal(getMediaKind('track.m4a'), 'audio');
  assert.equal(getMediaKind('C:\\Music\\song.OPUS'), 'audio');
  assert.equal(getMediaKind('.MP4'), 'video');
  assert.equal(getMediaKind('movie.MKV'), 'video');
  assert.equal(getMediaKind('clip.webm'), 'video');
  assert.equal(getMediaKind('.txt'), null);
  assert.equal(getMediaKind('cover.jpg'), null);
  assert.equal(getMediaKind(''), null);
  assert.equal(getMediaKind(null), null);

  assert.equal(isSupportedMedia('EPISODE 1.MP4'), true);
  assert.equal(isSupportedMedia('voice.ogg'), true);
  assert.equal(isSupportedMedia('readme.md'), false);
  assert.equal(isSupportedMedia(''), false);
  assert.equal(MAX_ITEMS, 20000);
});

test('fixture library scans nested audio and video in natural order', async () => {
  const result = await scanFolder(path.join(fixtures, 'library'));
  assert.equal(result.folder, path.join(fixtures, 'library'));
  assert.equal(result.folderName, 'library');
  assert.equal(result.truncated, false);
  assert.equal(result.skippedFolderCount, 0);
  assert.equal(result.limit, MAX_ITEMS);
  assert.deepEqual(result.counts, { all: 4, video: 2, audio: 2 });
  assert.deepEqual(result.items.map((item) => item.name), [
    '01-晨光.mp4',
    '02-暮色.webm',
    '03-海岸.mp3',
    '04-微风.flac'
  ]);
  assert.deepEqual(result.items.map((item) => item.relativePath), [
    '01-晨光.mp4',
    '02-暮色.webm',
    '轻音乐/03-海岸.mp3',
    '轻音乐/04-微风.flac'
  ]);
  assert.deepEqual(result.items.map((item) => item.kind), ['video', 'video', 'audio', 'audio']);
  assert.deepEqual(result.items.map((item) => item.extension), ['MP4', 'WEBM', 'MP3', 'FLAC']);
  assert.deepEqual(result.items.map((item) => item.parentFolder), ['library', 'library', '轻音乐', '轻音乐']);
  assert.deepEqual(result.items.map((item) => item.title), ['01-晨光', '02-暮色', '03-海岸', '04-微风']);

  for (const item of result.items) {
    assert.equal(item.path, path.resolve(item.path));
    assert.equal(item.id, item.path);
    assert.equal(item.url, pathToFileURL(item.path).href);
    assert.ok(item.size > 0);
    assert.ok(Number.isFinite(item.modifiedAt) && item.modifiedAt > 0);
  }
  // Hidden, unsupported and image files are ignored.
  assert.ok(result.items.every((item) => !item.name.startsWith('.')));
  assert.ok(result.items.every((item) => item.name !== 'notes.txt' && item.name !== 'cover.jpg'));
  assert.ok(result.items.every((item) => !item.name.includes('..')));
});

test('single media content can be scanned from its containing folder', async () => {
  const result = await scanFolder(path.join(fixtures, 'single'));
  assert.deepEqual(result.items.map((item) => item.name), ['单曲循环.mp4']);
  assert.equal(result.items[0].kind, 'video');
});

test('broken and empty fixture folders still produce stable results', async () => {
  const broken = await scanFolder(path.join(fixtures, 'broken'));
  assert.deepEqual(broken.items.map((item) => item.name), ['01-损坏的视频.mp4', '02-完好的片段.mp4']);
  assert.deepEqual(broken.counts, { all: 2, video: 2, audio: 0 });

  const empty = await scanFolder(path.join(fixtures, 'empty'));
  assert.deepEqual(empty.items, []);
  assert.deepEqual(empty.counts, { all: 0, video: 0, audio: 0 });
  assert.equal(empty.folderName, 'empty');
});

test('invalid and inaccessible paths produce friendly coded errors', async () => {
  await assert.rejects(scanFolder(''), { code: 'INVALID_PATH' });
  await assert.rejects(scanFolder('   '), { code: 'INVALID_PATH' });
  await assert.rejects(scanFolder(path.join(fixtures, 'library', '01-晨光.mp4')), { code: 'NOT_A_DIRECTORY' });
  await assert.rejects(scanFolder(path.join(fixtures, 'does-not-exist-xyz')), { code: 'FOLDER_UNREADABLE' });
});

test('recursive scan ignores hidden and junk directories and keeps natural numeric order', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'suibo-scan-'));
  try {
    await fs.mkdir(path.join(root, 'Season 2'));
    await fs.mkdir(path.join(root, 'Season 10'));
    await fs.mkdir(path.join(root, '.hidden'));
    await fs.mkdir(path.join(root, 'node_modules'));
    await fs.mkdir(path.join(root, 'empty-folder'));
    const files = [
      'show 10.mp4',
      'show 2.mp4',
      path.join('Season 2', 'episode 10.mp3'),
      path.join('Season 2', 'episode 2.mp3'),
      path.join('Season 10', 'episode 1.webm'),
      path.join('.hidden', 'secret.mp4'),
      path.join('node_modules', 'package.mp4'),
      'notes.txt',
      '.dotfile.mp4'
    ];
    for (const relative of files) {
      await fs.writeFile(path.join(root, relative), 'x');
    }

    const result = await scanFolder(root);
    assert.equal(result.folderName, path.basename(root));
    assert.equal(result.truncated, false);
    assert.equal(result.skippedFolderCount, 0);
    assert.deepEqual(result.counts, { all: 5, video: 3, audio: 2 });
    assert.deepEqual(result.items.map((item) => item.relativePath), [
      'Season 2/episode 2.mp3',
      'Season 2/episode 10.mp3',
      'Season 10/episode 1.webm',
      'show 2.mp4',
      'show 10.mp4'
    ]);
    assert.deepEqual(result.items.map((item) => item.parentFolder), ['Season 2', 'Season 2', 'Season 10', path.basename(root), path.basename(root)]);
    assert.ok(result.items.every((item) => !item.relativePath.includes('\\')));
    assert.ok(result.items.every((item) => item.url.startsWith('file:///')));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
